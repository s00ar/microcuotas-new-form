import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const readEnv = (file) => {
  const result = {};
  const content = fs.readFileSync(path.join(root, file), "utf8");
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (match) result[match[1].trim()] = match[2].trim();
  }
  return result;
};

const baseEnv = readEnv(".env");
const devEnv = readEnv(".env.development");
const expectedProjectId = "microcuotas-dev";
const aliases = JSON.parse(fs.readFileSync(path.join(root, ".firebaserc"), "utf8")).projects || {};
if (aliases.default !== expectedProjectId || aliases.prod !== expectedProjectId) {
  throw new Error("QA bloqueado: los alias Firebase no apuntan al proyecto productivo autorizado.");
}
const configuredProjectIds = [baseEnv.REACT_APP_FIREBASE_PROJECT_ID, devEnv.REACT_APP_FIREBASE_PROJECT_ID].filter(Boolean);
if (configuredProjectIds.some((projectId) => projectId !== expectedProjectId)) {
  throw new Error("QA bloqueado: una variable Firebase apunta a un proyecto no autorizado.");
}
const apiKey = devEnv.REACT_APP_FIREBASE_API_KEY || baseEnv.REACT_APP_FIREBASE_API_KEY;
const email = baseEnv.REACT_APP_FIREBASE_SERVICE_EMAIL;
const password = baseEnv.REACT_APP_FIREBASE_SERVICE_PASSWORD;
if (!apiKey) throw new Error("Falta REACT_APP_FIREBASE_API_KEY");

let authEndpoint = "accounts:signInWithPassword";
let authPayload = { email, password, returnSecureToken: true };
if (!email || !password) {
  const [{ initializeApp, cert }, { getAuth }, { getFirestore }] = await Promise.all([
    import("firebase-admin/app"),
    import("firebase-admin/auth"),
    import("firebase-admin/firestore"),
  ]);
  const serviceAccountPath = path.resolve(root, "..", "v4.0.6", "dev-key.json");
  if (!fs.existsSync(serviceAccountPath)) throw new Error("No se encontró la cuenta de servicio local de DEV");
  const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, "utf8"));
  if (serviceAccount.project_id !== expectedProjectId) {
    throw new Error("QA bloqueado: la cuenta de servicio no pertenece al proyecto productivo autorizado.");
  }
  const adminApp = initializeApp({ credential: cert(serviceAccount) }, "blocked-contacts-qa");
  const adminRows = await getFirestore(adminApp).collection("users").where("role", "==", "admin").limit(1).get();
  if (adminRows.empty) throw new Error("No existe un perfil admin para ejecutar QA");
  const uid = adminRows.docs[0].data()?.uid || adminRows.docs[0].id;
  authEndpoint = "accounts:signInWithCustomToken";
  authPayload = { token: await getAuth(adminApp).createCustomToken(uid), returnSecureToken: true };
}

const authResponse = await fetch(
  `https://identitytoolkit.googleapis.com/v1/${authEndpoint}?key=${encodeURIComponent(apiKey)}`,
  { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(authPayload) }
);
if (!authResponse.ok) throw new Error(`No se pudo autenticar el usuario QA (${authResponse.status})`);
const { idToken } = await authResponse.json();

const call = async (name, data = {}) => {
  const response = await fetch(`https://us-central1-microcuotas-dev.cloudfunctions.net/${name}`, {
    method: "POST",
    headers: { authorization: `Bearer ${idToken}`, "content-type": "application/json" },
    body: JSON.stringify({ data }),
  });
  const body = await response.json();
  if (!response.ok || body.error) {
    const error = new Error(body?.error?.message || `${name} respondió ${response.status}`);
    error.status = body?.error?.status;
    error.details = body?.error?.details;
    throw error;
  }
  return body.result;
};

const runSuffix = String(Date.now()).slice(-9);
const phoneSuffix = String(Date.now()).slice(-4);
const marker = "QA_BLOCKED_E2E_" + Date.now();
const original = {
  nombre: marker,
  email: "qa-" + runSuffix + "@example.invalid",
  telefono: "119999" + phoneSuffix,
  cuil: "20" + runSuffix,
  reason: "Prueba de QA automatizada",
};
const edited = { ...original, telefono: "119998" + phoneSuffix, reason: "Edición de prueba de QA" };
const propagated = {
  nombre: marker + " RELACIONADO",
  apellido: "PRUEBA",
  nombreCompleto: marker + " RELACIONADO PRUEBA",
  email: original.email,
  telefono: "119997" + phoneSuffix,
  cuil: "27" + String(Number(runSuffix) + 1).slice(-9).padStart(9, "0"),
  fechaNacimiento: "1990-01-01",
  titularidadConfirmada: true,
  estado: "aceptada",
  tipoPrestamo: "personal",
};
const isQaRow = (row) =>
  String(row.nombre || "").includes(marker) ||
  row.email === original.email ||
  [original.telefono, edited.telefono, propagated.telefono].includes(row.telefono) ||
  [original.cuil, propagated.cuil].includes(row.cuil);

let createdId = null;
try {
  const created = await call("manageBlockedContact", { action: "create", contact: original });
  createdId = created.id;
  let rows = await call("listBlockedContacts");
  if (!rows.some((row) => row.id === createdId && row.telefono === original.telefono)) throw new Error("El alta no apareció en el listado");
  console.log("OK alta manual");

  await call("manageBlockedContact", { action: "update", id: createdId, contact: edited });
  rows = await call("listBlockedContacts");
  if (!rows.some((row) => row.id === createdId && row.telefono === edited.telefono && row.reason === edited.reason)) throw new Error("La edición no quedó persistida");
  console.log("OK modificación manual");

  let rejected = false;
  try {
    await call("submitSolicitud", propagated);
  } catch (error) {
    rejected = error.details?.reason === "blocked_contact" || error.status === "FAILED_PRECONDITION";
  }
  if (!rejected) throw new Error("La solicitud que reutilizó el email bloqueado no fue rechazada");
  console.log("OK rechazo automático");

  rows = await call("listBlockedContacts");
  const automatic = rows.find(
    (row) => row.origin === "automatic" && row.telefono === propagated.telefono && row.cuil === propagated.cuil
  );
  if (!automatic) throw new Error("Los datos adicionales no fueron agregados al listado de bloqueados");
  console.log("OK propagación de nombre, teléfono y CUIL adicionales");
} finally {
  const rows = await call("listBlockedContacts");
  const qaRows = rows.filter((row) => isQaRow(row) && row.active !== false);
  for (const row of qaRows) await call("manageBlockedContact", { action: "revoke", id: row.id });
  const remaining = (await call("listBlockedContacts")).filter((row) => isQaRow(row) && row.active !== false);
  if (remaining.length) throw new Error("No se pudieron limpiar todos los registros QA");
  console.log("OK revocación de bloqueos QA; se conservan los eventos de auditoría");
}
