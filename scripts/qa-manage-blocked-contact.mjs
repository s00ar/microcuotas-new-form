import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { Timestamp, getFirestore } from "firebase-admin/firestore";

const root = process.cwd();
const projectId = "microcuotas-dev";
const aliases = JSON.parse(fs.readFileSync(path.join(root, ".firebaserc"), "utf8")).projects || {};
if (aliases.default !== projectId || aliases.prod !== projectId) throw new Error("QA bloqueado: alias Firebase incorrecto.");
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
const env = { ...readEnv(".env"), ...readEnv(".env.development") };
const apiKey = process.env.REACT_APP_FIREBASE_API_KEY || env.REACT_APP_FIREBASE_API_KEY;
if (!apiKey) throw new Error("Falta REACT_APP_FIREBASE_API_KEY.");
const serviceAccount = JSON.parse(fs.readFileSync(path.join(root, "dev-key.json"), "utf8"));
if (serviceAccount.project_id !== projectId) throw new Error("La cuenta de servicio no pertenece al proyecto productivo autorizado.");
const app = initializeApp({ credential: cert(serviceAccount), projectId }, "qa-manage-blocked-contact");
const db = getFirestore(app);
const auth = getAuth(app);
const marker = `QA_MANAGE_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
const email = `qa-${marker.toLowerCase()}@example.invalid`;
const phone = `11${String(Date.now()).slice(-8)}`;
const cuil = `20${String(Date.now()).slice(-9)}`;
const originalReason = `Prueba manual ${marker}`;
const editedReason = `Motivo editado ${marker}`;
const indexId = (type, value) => `${type}_${crypto.createHash("sha256").update(`${type}:${value}`).digest("hex")}`;
const identifiers = new Map([
  [indexId("nombre", marker.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()), { type: "nombre", value: marker }],
  [indexId("email", email), { type: "email", value: email }],
  [indexId("telefono", phone), { type: "telefono", value: phone }],
  [indexId("cuil", cuil), { type: "cuil", value: cuil }],
]);

let token;
let contactId;
let originalEventAt;
let cleanupVerified = false;
const call = async (name, data) => {
  const response = await fetch(`https://us-central1-${projectId}.cloudfunctions.net/${name}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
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

try {
  const adminProfile = await db.collection("users").where("role", "==", "admin").limit(1).get();
  if (adminProfile.empty) throw new Error("No hay un perfil admin productivo para el QA autorizado.");
  const adminUid = adminProfile.docs[0].data()?.uid || adminProfile.docs[0].id;
  await auth.getUser(adminUid);
  const customToken = await auth.createCustomToken(adminUid);
  const signIn = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  if (!signIn.ok) throw new Error(`No se pudo autenticar la cuenta QA (${signIn.status}).`);
  token = (await signIn.json()).idToken;

  const created = await call("manageBlockedContact", {
    action: "create",
    contact: { nombre: marker, nombreCompleto: marker, email, telefono: phone, cuil, reason: originalReason },
  });
  contactId = created.id;
  const first = await db.collection("blockedContacts").doc(contactId).get();
  if (!first.exists || first.data()?.active !== true) throw new Error("No se creó el bloqueo manual activo.");
  originalEventAt = first.data()?.eventAt;
  if (!(originalEventAt instanceof Timestamp) || first.data()?.reason !== originalReason) throw new Error("El bloqueo no conservó la fecha y el motivo original.");
  for (const id of identifiers.keys()) {
    const row = await db.collection("blockedIdentifiers").doc(id).get();
    if (!row.exists || row.data()?.active !== true || !row.data()?.contactIds?.includes(contactId)) throw new Error("Falta un índice de identidad del bloqueo manual.");
  }
  const listed = await call("listBlockedContacts", {});
  if (!listed.some((row) => row.id === contactId && row.eventAt && row.reason === originalReason && row.origin === "manual")) {
    throw new Error("El listado de bloqueos no muestra fecha, motivo y origen.");
  }
  console.log("OK alta y listado de bloqueo manual con CUIL, nombre, teléfono y correo.");

  const updatedPhone = `11${String(Number(phone.slice(-8)) + 1).padStart(8, "0")}`;
  await call("manageBlockedContact", {
    action: "update",
    id: contactId,
    contact: { nombre: marker, nombreCompleto: marker, email, telefono: updatedPhone, cuil, reason: editedReason },
  });
  const updated = (await db.collection("blockedContacts").doc(contactId).get()).data();
  if (updated.reason !== editedReason || updated.eventAt.toMillis() !== originalEventAt.toMillis() || updated.telefono !== updatedPhone) {
    throw new Error("La edición modificó la fecha original o no persistió los datos.");
  }
  if ((await db.collection("blockedIdentifiers").doc(indexId("telefono", phone)).get()).exists) throw new Error("El índice anterior del teléfono sigue activo.");
  if (!(await db.collection("blockedIdentifiers").doc(indexId("telefono", updatedPhone)).get()).exists) throw new Error("No se creó el índice del teléfono actualizado.");
  console.log("OK edición sin cambiar la fecha original y con actualización de índices.");

  await call("manageBlockedContact", { action: "revoke", id: contactId });
  const revoked = (await db.collection("blockedContacts").doc(contactId).get()).data();
  if (revoked.active !== false || revoked.eventAt.toMillis() !== originalEventAt.toMillis()) throw new Error("La revocación alteró la fecha original o no revocó el bloqueo.");
  for (const id of [...identifiers.keys(), indexId("telefono", updatedPhone)]) {
    if ((await db.collection("blockedIdentifiers").doc(id).get()).exists) throw new Error("Quedó activo un índice después de la revocación.");
  }
  console.log("OK revocación administrativa e índices retirados.");
} finally {
  let cleanupId = contactId;
  if (!cleanupId) {
    const candidates = await db.collection("blockedContacts").where("email", "==", email).get();
    const exact = candidates.docs.find((row) => row.data()?.nombre === marker && row.data()?.origin === "manual");
    if (exact) cleanupId = exact.id;
  }
  if (cleanupId) {
    const ref = db.collection("blockedContacts").doc(cleanupId);
    const snapshot = await ref.get();
    if (snapshot.exists) {
      const data = snapshot.data();
      if (data.nombre !== marker || data.email !== email || data.cuil !== cuil || data.origin !== "manual") {
        throw new Error("Limpieza bloqueada: el contacto no coincide exactamente con los marcadores QA.");
      }
      if (data.active !== false && token) await call("manageBlockedContact", { action: "revoke", id: cleanupId });
      const batch = db.batch();
      let writes = 0;
      for (const id of new Set([...identifiers.keys(), indexId("telefono", `11${String(Number(phone.slice(-8)) + 1).padStart(8, "0")}`)])) {
        const indexRef = db.collection("blockedIdentifiers").doc(id);
        const index = await indexRef.get();
        if (!index.exists) continue;
        const remaining = (index.data()?.contactIds || []).filter((item) => item !== cleanupId);
        if (remaining.length) batch.update(indexRef, { contactIds: remaining, updatedAt: Timestamp.now() });
        else batch.delete(indexRef);
        writes += 1;
      }
      batch.delete(ref);
      writes += 1;
      if (writes) await batch.commit();
    }
  }
  const remainingContact = cleanupId ? await db.collection("blockedContacts").doc(cleanupId).get() : null;
  const allIndexIds = [...new Set([...identifiers.keys(), indexId("telefono", `11${String(Number(phone.slice(-8)) + 1).padStart(8, "0")}`)])];
  const remainingIndexes = await Promise.all(allIndexIds.map((id) => db.collection("blockedIdentifiers").doc(id).get()));
  cleanupVerified = !remainingContact?.exists && remainingIndexes.every((row) => !row.exists || !row.data()?.contactIds?.includes(cleanupId));
  if (!cleanupVerified) throw new Error("No se pudo limpiar el bloqueo de prueba.");
  await app.delete();
  console.log("OK limpieza de contacto e índices sintéticos; no se crearon solicitudes ni eventos.");
}

if (!cleanupVerified) process.exitCode = 1;
