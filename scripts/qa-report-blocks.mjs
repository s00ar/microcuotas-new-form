import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { Timestamp, getFirestore } from "firebase-admin/firestore";

const root = process.cwd();
const expectedProjectId = "microcuotas-dev";
const aliases = JSON.parse(fs.readFileSync(path.join(root, ".firebaserc"), "utf8")).projects || {};
if (aliases.default !== expectedProjectId || aliases.prod !== expectedProjectId) {
  throw new Error("QA bloqueado: los alias Firebase no apuntan al proyecto productivo autorizado.");
}

const readEnv = (file) => {
  const result = {};
  const fullPath = path.join(root, file);
  if (!fs.existsSync(fullPath)) return result;
  for (const line of fs.readFileSync(fullPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (match) result[match[1].trim()] = match[2].trim();
  }
  return result;
};
const baseEnv = readEnv(".env");
const devEnv = readEnv(".env.development");
for (const projectId of [baseEnv.REACT_APP_FIREBASE_PROJECT_ID, devEnv.REACT_APP_FIREBASE_PROJECT_ID].filter(Boolean)) {
  if (projectId !== expectedProjectId) throw new Error("QA bloqueado: una variable Firebase apunta a otro proyecto.");
}
const apiKey = process.env.REACT_APP_FIREBASE_API_KEY || devEnv.REACT_APP_FIREBASE_API_KEY || baseEnv.REACT_APP_FIREBASE_API_KEY;
if (!apiKey) throw new Error("Falta REACT_APP_FIREBASE_API_KEY.");

const keyPath = path.join(root, "dev-key.json");
const serviceAccount = JSON.parse(fs.readFileSync(keyPath, "utf8"));
if (serviceAccount.project_id !== expectedProjectId) throw new Error("La cuenta de servicio no pertenece al proyecto productivo autorizado.");
const app = initializeApp({ credential: cert(serviceAccount), projectId: expectedProjectId }, "qa-report-blocks");
const db = getFirestore(app);
const auth = getAuth(app);
const prefix = `qa_report_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
const reason = `Prueba QA automatizada ${prefix}`;
const nonce = crypto.randomBytes(4).readUInt32BE(0).toString().padStart(10, "0");
const requests = [0, 1, 2].map((index) => {
  const id = `${prefix}_${index}`;
  const cuilSuffix = (Number(nonce.slice(-8)) + index).toString().padStart(8, "0");
  const phoneSuffix = (Number(nonce.slice(-8)) + index + 10000000).toString().padStart(8, "0").slice(-8);
  const nombreCompleto = `Prueba QA ${prefix} ${index}`;
  return {
    id,
    data: {
      nombre: nombreCompleto,
      apellido: `Prueba ${index}`,
      nombreCompleto,
      cuil: `20${cuilSuffix}${index}`,
      telefono: `11${phoneSuffix}`,
      email: `qa-${prefix}-${index}@example.invalid`,
      fechaNacimiento: "1990-01-01",
      estado: "pendiente",
      timestamp: Timestamp.now(),
      qaMarker: prefix,
    },
  };
});
const contactIds = requests.map((request) => `report_${request.id}`);
const identifiers = new Map();
for (const { data } of requests) {
  const normalized = {
    nombre: data.nombreCompleto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").toLowerCase(),
    email: data.email.toLowerCase(),
    telefono: data.telefono.replace(/\D/g, ""),
    cuil: data.cuil.replace(/\D/g, ""),
  };
  for (const [type, value] of Object.entries(normalized)) {
    const hash = crypto.createHash("sha256").update(`${type}:${value}`).digest("hex");
    identifiers.set(`${type}_${hash}`, { type, value });
  }
}

const getIdToken = async (uid) => {
  const customToken = await auth.createCustomToken(uid);
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  if (!response.ok) throw new Error(`No se pudo autenticar la cuenta QA (${response.status}).`);
  return (await response.json()).idToken;
};

const call = async (name, data, idToken) => {
  const response = await fetch(`https://us-central1-${expectedProjectId}.cloudfunctions.net/${name}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(idToken ? { authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify({ data }),
  });
  const body = await response.json();
  if (!response.ok || body.error) {
    const error = new Error(body?.error?.message || `${name} respondió ${response.status}`);
    error.status = body?.error?.status;
    throw error;
  }
  return body.result;
};

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
let createdRequestIds = [];
let cleanupVerified = false;
let adminToken = null;

try {
  const adminProfile = await db.collection("users").where("role", "==", "admin").limit(1).get();
  if (adminProfile.empty) throw new Error("No hay un perfil admin productivo para el QA autorizado.");
  const adminUid = adminProfile.docs[0].data()?.uid || adminProfile.docs[0].id;
  await auth.getUser(adminUid);
  adminToken = await getIdToken(adminUid);

  const requestRefs = requests.map(({ id }) => db.collection("clientes").doc(id));
  const existing = await Promise.all(requestRefs.map((ref) => ref.get()));
  assert(existing.every((snapshot) => !snapshot.exists), "El marcador sintético ya existe; se cancela para no tocar datos ajenos.");
  for (let index = 0; index < requests.length; index += 1) {
    await requestRefs[index].create(requests[index].data);
    createdRequestIds.push(requests[index].id);
  }

  const result = await call("blockSolicitudesFromReport", {
    solicitudIds: requests.slice(0, 2).map(({ id }) => id),
    reason,
  }, adminToken);
  assert(result.results?.length === 2, "El bloqueo masivo no devolvió dos resultados.");
  assert(result.results.every((item) => item.status === "blocked"), "El bloqueo masivo no bloqueó ambas solicitudes.");
  for (let index = 0; index < 2; index += 1) {
    const contactId = contactIds[index];
    const contact = await db.collection("blockedContacts").doc(contactId).get();
    const request = await requestRefs[index].get();
    assert(contact.exists, "No se creó el contacto bloqueado de prueba.");
    assert(contact.data().active === true && contact.data().source === "report", "El origen o estado del bloqueo es incorrecto.");
    assert(contact.data().reason === reason && contact.data().eventAt instanceof Timestamp, "No persistieron el motivo específico y la fecha original.");
    assert(request.exists && request.data().qaMarker === prefix, "La solicitud original no se conservó.");
    assert(request.data().blockedContactId === contactId && request.data().blockReason === reason, "La solicitud no quedó vinculada al bloqueo.");
    for (const identifierId of contact.data().identifierIds) {
      const indexDoc = await db.collection("blockedIdentifiers").doc(identifierId).get();
      assert(indexDoc.exists && indexDoc.data().active === true && indexDoc.data().contactIds.includes(contactId), "No se propagó un identificador bloqueado.");
    }
  }
  console.log("OK bloqueo masivo desde Reportes, campos, fecha, motivo y propagación.");

  const list = await call("listBlockedContacts", {}, adminToken);
  assert(contactIds.slice(0, 2).every((id) => list.some((item) => item.id === id && item.reason === reason && item.source === "report" && item.eventAt)),
    "El listado no expone motivo, origen y fecha del bloqueo de prueba.");
  console.log("OK listado productivo de bloqueos.");

  const idempotent = await call("blockSolicitudesFromReport", {
    solicitudIds: requests.slice(0, 2).map(({ id }) => id),
    reason: "Motivo alternativo que no debe reemplazar el primero",
  }, adminToken);
  assert(idempotent.results.every((item) => item.status === "already_blocked"), "La repetición de la operación no fue idempotente.");
  console.log("OK idempotencia.");

  let atomicFailure = false;
  try {
    await call("blockSolicitudesFromReport", {
      solicitudIds: [requests[2].id, `${prefix}_missing`],
      reason,
    }, adminToken);
  } catch (error) {
    atomicFailure = error.status === "NOT_FOUND";
  }
  assert(atomicFailure, "El lote incompleto no se rechazó atómicamente.");
  assert(!(await db.collection("blockedContacts").doc(contactIds[2]).get()).exists, "El fallo parcial dejó un bloqueo huérfano.");
  assert(!(await requestRefs[2].get()).data()?.blockedAt, "El fallo parcial modificó la solicitud.");
  console.log("OK fallo atómico sin escrituras parciales.");

  let anonymousDenied = false;
  try {
    await call("blockSolicitudesFromReport", { solicitudIds: [requests[2].id], reason });
  } catch (error) {
    anonymousDenied = error.status === "UNAUTHENTICATED";
  }
  assert(anonymousDenied, "La llamada anónima no fue rechazada.");
  console.log("OK rechazo de usuario anónimo.");

  const reportProfile = await db.collection("users").where("role", "==", "report").limit(1).get();
  if (!reportProfile.empty) {
    const reportUid = reportProfile.docs[0].data()?.uid || reportProfile.docs[0].id;
    try {
      await auth.getUser(reportUid);
      const reportToken = await getIdToken(reportUid);
      const reportRetry = await call("blockSolicitudesFromReport", {
        solicitudIds: [requests[0].id],
        reason,
      }, reportToken);
      assert(reportRetry.results[0].status === "already_blocked", "El rol report no pudo ejecutar el bloqueo permitido.");
      console.log("OK autorización del rol report.");
    } catch (error) {
      if (error.code === "auth/user-not-found") console.log("SKIP rol report: el perfil no tiene cuenta Authentication vigente.");
      else throw error;
    }
  } else {
    console.log("SKIP rol report: no existe perfil de ese rol en producción.");
  }

  const userProfile = await db.collection("users").where("role", "==", "user").limit(1).get();
  if (!userProfile.empty) {
    const userUid = userProfile.docs[0].data()?.uid || userProfile.docs[0].id;
    try {
      await auth.getUser(userUid);
      const userToken = await getIdToken(userUid);
      let denied = false;
      try {
        await call("blockSolicitudesFromReport", { solicitudIds: [requests[2].id], reason }, userToken);
      } catch (error) {
        denied = error.status === "PERMISSION_DENIED";
      }
      assert(denied, "El rol user pudo bloquear solicitudes desde Reportes.");
      console.log("OK rechazo del rol user.");
    } catch (error) {
      if (error.code === "auth/user-not-found") console.log("SKIP rol user: el perfil no tiene cuenta Authentication vigente.");
      else throw error;
    }
  } else {
    console.log("SKIP rol user: no existe perfil de ese rol en producción.");
  }
} finally {
  try {
    const qaContactSet = new Set(contactIds);
    const cleanupIdentifierIds = new Set();
    const batch = db.batch();
    const eventRefs = new Map();
    let writeCount = 0;

    for (const contactId of contactIds) {
    const contactRef = db.collection("blockedContacts").doc(contactId);
    const contact = await contactRef.get();
    if (contact.exists) {
      const data = contact.data();
      if (data.source !== "report" || data.solicitudId !== contactId.slice("report_".length) || data.reason !== reason) {
        throw new Error("Limpieza bloqueada: el documento no coincide exactamente con los marcadores QA.");
      }
      (data.identifierIds || []).forEach((identifierId) => cleanupIdentifierIds.add(identifierId));
      const events = await db.collection("antifraudEvents").where("blockedContactId", "==", contactId).get();
      for (const event of events.docs) {
        if (event.data()?.reason !== reason || event.data()?.source !== "report") {
          throw new Error("Limpieza bloqueada: el evento de auditoría no coincide exactamente con los marcadores QA.");
        }
        eventRefs.set(event.ref.path, event.ref);
      }
      batch.delete(contactRef);
      writeCount += 1;
    }
    }

    for (const identifierId of cleanupIdentifierIds) {
    const identifierRef = db.collection("blockedIdentifiers").doc(identifierId);
    const identifier = await identifierRef.get();
    if (!identifier.exists) continue;
    const remainingContactIds = (identifier.data()?.contactIds || []).filter((id) => !qaContactSet.has(id));
    if (remainingContactIds.length) {
      batch.update(identifierRef, {
        contactIds: remainingContactIds,
        updatedAt: Timestamp.now(),
      });
      writeCount += 1;
    } else {
      batch.delete(identifierRef);
      writeCount += 1;
    }
    }

    for (const eventRef of eventRefs.values()) {
      batch.delete(eventRef);
      writeCount += 1;
    }
    for (const requestId of createdRequestIds) {
      const requestRef = db.collection("clientes").doc(requestId);
      const request = await requestRef.get();
      if (request.exists && request.data()?.qaMarker === prefix) {
        batch.delete(requestRef);
        writeCount += 1;
      }
    }
    if (writeCount > 0) await batch.commit();

    const remaining = await Promise.all([
      ...createdRequestIds.map((id) => db.collection("clientes").doc(id).get()),
      ...contactIds.map((id) => db.collection("blockedContacts").doc(id).get()),
      ...[...cleanupIdentifierIds].map((id) => db.collection("blockedIdentifiers").doc(id).get()),
    ]);
    const remainingAudits = await Promise.all(contactIds.map((id) =>
      db.collection("antifraudEvents").where("blockedContactId", "==", id).get()
    ));
    cleanupVerified = remaining.every((snapshot) => !snapshot.exists) && remainingAudits.every((snapshot) => snapshot.empty);
    if (!cleanupVerified) throw new Error("No se pudieron limpiar todos los registros sintéticos.");
    console.log("OK limpieza de solicitudes, bloqueos, índices y auditoría sintéticos.");
  } finally {
    await app.delete();
  }
}

if (!cleanupVerified) process.exitCode = 1;
