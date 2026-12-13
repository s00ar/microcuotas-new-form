import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const root = process.cwd();
const projectId = "microcuotas-dev";
const aliases = JSON.parse(fs.readFileSync(path.join(root, ".firebaserc"), "utf8")).projects || {};
if (aliases.default !== projectId || aliases.prod !== projectId) throw new Error("QA bloqueado: alias Firebase incorrecto.");
const serviceAccount = JSON.parse(fs.readFileSync(path.join(root, "dev-key.json"), "utf8"));
if (serviceAccount.project_id !== projectId) throw new Error("La cuenta de servicio no pertenece al proyecto productivo autorizado.");
const app = initializeApp({ credential: cert(serviceAccount), projectId }, "qa-production-submission-age");
const db = getFirestore(app);
const prefix = `QA_AGE_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
const nonce = crypto.randomInt(10000000, 99999999);

const makeValidCuil = (serial) => {
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  for (let offset = 0; offset < 1000; offset += 1) {
    const body = String(((nonce + serial + offset) % 90000000) + 10000000).padStart(8, "0");
    const base = `20${body}`;
    const sum = [...base].reduce((total, digit, index) => total + Number(digit) * weights[index], 0);
    const remainder = sum % 11;
    const check = remainder === 0 ? 0 : 11 - remainder;
    if (check < 10) return `${base}${check}`;
  }
  throw new Error("No se pudo generar un CUIL sintético válido.");
};

const testAges = [29, 30, 31, 69, 70, 71];
const claims = [];
const payloads = [];
for (let index = 0; index < testAges.length; index += 1) {
  const age = testAges[index];
  const cuil = makeValidCuil(index * 1500);
  const email = `qa-${prefix.toLowerCase()}-${age}@example.invalid`;
  const phone = `11${String((nonce + index * 100003) % 90000000 + 10000000).padStart(8, "0")}`;
  const nombre = `Prueba QA ${prefix} ${age}`;
  const payload = {
    nombre,
    apellido: "Solicitud sintética",
    nombreCompleto: `${nombre} Solicitud sintética`,
    cuil,
    email,
    telefono: phone,
    fechaNacimiento: `${String(2026 - age).padStart(4, "0")}-12-13`,
    estado: "pendiente",
    tipoPrestamo: "personal",
    titularidadConfirmada: true,
    qaMarker: prefix,
  };
  const normalized = {
    nombre: payload.nombreCompleto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").toLowerCase(),
    email: payload.email.toLowerCase(),
    telefono: payload.telefono.replace(/\D/g, ""),
    cuil: payload.cuil.replace(/\D/g, ""),
  };
  const indexIds = Object.entries(normalized).map(([type, value]) => `${type}_${crypto.createHash("sha256").update(`${type}:${value}`).digest("hex")}`);
  payloads.push({ age, payload, indexIds });
  claims.push(...indexIds.map((id) => ({ id, cuil })));
}

const call = async (data) => {
  const response = await fetch(`https://us-central1-${projectId}.cloudfunctions.net/submitSolicitud`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data }),
  });
  const body = await response.json();
  if (!response.ok || body.error) {
    const error = new Error(body?.error?.message || `submitSolicitud respondió ${response.status}`);
    error.status = body?.error?.status;
    error.details = body?.error?.details;
    return { accepted: false, error };
  }
  return { accepted: true, result: body.result };
};

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const failures = [];
const createdApplicationIds = new Set();
let cleanupVerified = false;

try {
  for (const { age, payload, indexIds } of payloads) {
    const cuilQuery = await db.collection("clientes").where("cuil", "==", payload.cuil).limit(1).get();
    const emailQuery = await db.collection("clientes").where("email", "==", payload.email).limit(1).get();
    const existingClaims = await Promise.all(indexIds.map((id) => db.collection("identityClaims").doc(id).get()));
    const existingIndexes = await Promise.all(indexIds.map((id) => db.collection("blockedIdentifiers").doc(id).get()));
    if (!cuilQuery.empty || !emailQuery.empty || existingClaims.some((row) => row.exists) || existingIndexes.some((row) => row.exists)) {
      throw new Error("QA bloqueado: un identificador sintético ya existe en producción.");
    }
  }

  for (const { age, payload } of payloads) {
    const outcome = await call(payload);
    const expectedAllowed = age >= 30 && age <= 70;
    const passed = outcome.accepted === expectedAllowed &&
      (expectedAllowed || outcome.error?.details?.reason === "age_out_of_range");
    if (outcome.accepted) {
      const emailRows = await db.collection("clientes").where("email", "==", payload.email).get();
      for (const document of emailRows.docs) createdApplicationIds.add(document.id);
      const applicationId = outcome.result?.applicationId || outcome.result?.id;
      if (applicationId) createdApplicationIds.add(applicationId);
    }
    if (!passed) {
      failures.push(`age ${age}: unexpected ${outcome.accepted ? "acceptance" : outcome.error?.status || "rejection"}`);
      console.log(`FAIL edad ${age}`);
    } else {
      console.log(`OK edad ${age}: ${expectedAllowed ? "permitida" : "rechazada"}`);
    }
  }
} finally {
  try {
    const applicationRefs = new Map();
    for (const { payload } of payloads) {
      const byEmail = await db.collection("clientes").where("email", "==", payload.email).get();
      const byCuil = await db.collection("clientes").where("cuil", "==", payload.cuil).get();
      for (const row of [...byEmail.docs, ...byCuil.docs]) {
        const data = row.data() || {};
        if (data.email !== payload.email || data.cuil !== payload.cuil || !String(data.nombreCompleto || data.nombre || "").includes(prefix)) {
          throw new Error("Limpieza bloqueada: el registro no coincide exactamente con los marcadores QA.");
        }
        applicationRefs.set(row.ref.path, row.ref);
        createdApplicationIds.add(row.id);
      }
    }
    for (const applicationId of createdApplicationIds) {
      const ref = db.collection("clientes").doc(applicationId);
      const request = await ref.get();
      if (!request.exists) continue;
      const data = request.data() || {};
      const isQaRecord = payloads.some(({ payload }) =>
        data.email === payload.email || data.cuil === payload.cuil || data.qaMarker === prefix
      );
      if (!isQaRecord) throw new Error("Limpieza bloqueada: el ID devuelto no contiene marcadores sintéticos.");
      applicationRefs.set(ref.path, ref);
    }

    const batch = db.batch();
    let writeCount = 0;
    for (const ref of applicationRefs.values()) {
      batch.delete(ref);
      writeCount += 1;
    }
    for (const { id, cuil } of claims) {
      const ref = db.collection("identityClaims").doc(id);
      const claim = await ref.get();
      if (!claim.exists) continue;
      const data = claim.data() || {};
      if (data.cuil === cuil && createdApplicationIds.has(data.lastApplicationId)) {
        batch.delete(ref);
        writeCount += 1;
      }
    }
    if (writeCount) await batch.commit();

    const leftovers = [];
    for (const { payload, indexIds } of payloads) {
      const [emailRows, cuilRows, relatedClaims, relatedBlocks] = await Promise.all([
        db.collection("clientes").where("email", "==", payload.email).get(),
        db.collection("clientes").where("cuil", "==", payload.cuil).get(),
        Promise.all(indexIds.map((id) => db.collection("identityClaims").doc(id).get())),
        Promise.all(indexIds.map((id) => db.collection("blockedIdentifiers").doc(id).get())),
      ]);
      if (!emailRows.empty || !cuilRows.empty || relatedClaims.some((row) => row.exists) || relatedBlocks.some((row) => row.exists)) {
        leftovers.push(payload.cuil);
      }
    }
    cleanupVerified = leftovers.length === 0;
    if (!cleanupVerified) throw new Error("No se limpiaron todos los registros sintéticos de QA.");
    console.log("OK limpieza de solicitudes e índices de identidad sintéticos.");
  } finally {
    await app.delete();
  }
}

if (!cleanupVerified) failures.push("synthetic cleanup failed");
if (failures.length) throw new Error(failures.join("; "));
