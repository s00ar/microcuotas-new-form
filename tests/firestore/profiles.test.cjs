const { readFileSync } = require("node:fs");
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, setDoc, getDoc, deleteDoc, deleteField, query, collection, where, getDocs, updateDoc } = require("firebase/firestore");
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: "demo-microcuotas", firestore: { rules: readFileSync("../../firestore.rules", "utf8") } });
});
after(async () => { if (env) await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });
const dbFor = (uid) => env.authenticatedContext(uid).firestore();
const seed = (id, data) => env.withSecurityRulesDisabled(async (context) => setDoc(doc(context.firestore(), "users", id), data));

test("permite crear solamente el perfil propio con rol user", async () => {
  const db = dbFor("new-user");
  await assertSucceeds(setDoc(doc(db, "users", "new-user"), { uid: "new-user", role: "user" }));
  await assertFails(setDoc(doc(db, "users", "another-user"), { uid: "new-user", role: "user" }));
  await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), "users", "guest"), { uid: "guest", role: "user" }));
});

test("rechaza roles privilegiados, ausentes y fuentes legacy falsas", async () => {
  const db = dbFor("attacker");
  await seed("someone-else", { uid: "owner", role: "admin" });
  for (const payload of [
    { role: "admin" }, { role: "report" }, {},
    { role: "admin", legacyProfileId: "missing" },
    { role: "admin", legacyProfileId: "someone-else" },
    { role: "admin", legacyProfileId: "attacker" },
    { role: "admin", legacyProfileId: 123 },
    { role: "user", uid: "owner" },
  ]) await assertFails(setDoc(doc(db, "users", "attacker"), { uid: "attacker", ...payload }));
});

for (const role of ["admin", "report", "user"]) {
  test(`solo admin/report actualizan el estado de una solicitud (${role})`, async () => {
    await seed(role, { uid: role, role });
    await env.withSecurityRulesDisabled(async (context) =>
      setDoc(doc(context.firestore(), "clientes", "request"), {
        cuil: "27123456789",
        estado: "pendiente",
        timestamp: 1,
        motivoRechazo: "",
      })
    );

    const update = updateDoc(doc(dbFor(role), "clientes", "request"), { estado: "aceptada" });
    if (role === "user") {
      await assertFails(update);
    } else {
      await assertSucceeds(update);
      await assertFails(updateDoc(doc(dbFor(role), "clientes", "request"), { cuil: "20999888777" }));
      await assertFails(updateDoc(doc(dbFor(role), "clientes", "request"), { blockedAt: 123 }));
      await assertFails(updateDoc(doc(dbFor(role), "clientes", "request"), { timestamp: deleteField() }));
    }
  });
}

test("solo admin y report pueden consultar solicitudes", async () => {
  await seed("admin", { uid: "admin", role: "admin" });
  await seed("report", { uid: "report", role: "report" });
  await seed("user", { uid: "user", role: "user" });
  await env.withSecurityRulesDisabled(async (context) =>
    setDoc(doc(context.firestore(), "clientes", "request"), {
      cuil: "27123456789",
      estado: "pendiente",
      timestamp: 1,
    })
  );

  for (const role of ["admin", "report"]) {
    await assertSucceeds(getDoc(doc(dbFor(role), "clientes", "request")));
    await assertSucceeds(getDocs(collection(dbFor(role), "clientes")));
  }
  for (const role of ["user", "anonymous"]) {
    const db = role === "anonymous" ? env.unauthenticatedContext().firestore() : dbFor(role);
    await assertFails(getDoc(doc(db, "clientes", "request")));
    await assertFails(getDocs(collection(db, "clientes")));
  }
});

test("solo las funciones confiables pueden leer o escribir índices antifraude", async () => {
  await seed("admin", { uid: "admin", role: "admin" });
  for (const role of ["admin", "report", "user", "anonymous"]) {
    if (role === "report") await seed("report", { uid: "report", role: "report" });
    if (role === "user") await seed("user", { uid: "user", role: "user" });
    const db = role === "anonymous" ? env.unauthenticatedContext().firestore() : dbFor(role);
    await assertFails(getDoc(doc(db, "blockedContacts", "contact")));
    await assertFails(setDoc(doc(db, "blockedIdentifiers", "identifier"), { active: true }));
    await assertFails(setDoc(doc(db, "identityClaims", "claim"), { cuil: "27123456789" }));
    await assertFails(setDoc(doc(db, "antifraudEvents", "event"), { reason: "test" }));
  }
});

test("rechaza actualizaciones de solicitudes sin autenticacion", async () => {
  await env.withSecurityRulesDisabled(async (context) =>
    setDoc(doc(context.firestore(), "clientes", "request"), {
      cuil: "27123456789",
      estado: "pendiente",
      timestamp: 1,
    })
  );
  await assertFails(
    updateDoc(doc(env.unauthenticatedContext().firestore(), "clientes", "request"), { estado: "aceptada" })
  );
});

for (const role of ["admin", "report", "user"]) {
  test(`preserva perfil canonico existente ${role}, lectura y permisos`, async () => {
    const original = { uid: "existing", role, name: "Perfil existente", custom: { retained: true } };
    await seed("existing", original);
    const db = dbFor("existing");
    assert.deepEqual((await assertSucceeds(getDoc(doc(db, "users", "existing")))).data(), original);
    await assertFails(setDoc(doc(db, "users", "existing"), { role: "user" }, { merge: true }));
    await assertFails(deleteDoc(doc(db, "users", "existing")));
    const write = setDoc(doc(db, "config", "simulationParams"), { whatsappPhone: "5491123214014" });
    await (role === "admin" ? assertSucceeds(write) : assertFails(write));
    await env.withSecurityRulesDisabled(async (context) => setDoc(doc(context.firestore(), "clientes", "request"), { cuil: "27123456789", estado: "pendiente", timestamp: 1 }));
    await assertFails(deleteDoc(doc(db, "clientes", "request")));
    assert.deepEqual((await getDoc(doc(db, "users", "existing"))).data(), original);
  });

  test(`migra perfil legacy ${role} conservando fuente y permisos`, async () => {
    const original = { uid: "legacy-user", role, name: "Legacy", custom: "intacto" };
    await seed("random-old-id", original);
    const db = dbFor("legacy-user");
    const profiles = await assertSucceeds(getDocs(query(collection(db, "users"), where("uid", "==", "legacy-user"))));
    assert.equal(profiles.docs[0].id, "random-old-id");
    await assertFails(setDoc(doc(db, "users", "legacy-user"), { uid: "legacy-user", role: role === "admin" ? "report" : "admin", legacyProfileId: "random-old-id" }));
    await assertSucceeds(setDoc(doc(db, "users", "legacy-user"), { uid: "legacy-user", role, legacyProfileId: "random-old-id" }));
    assert.deepEqual((await getDoc(doc(db, "users", "random-old-id"))).data(), original);
    const write = setDoc(doc(db, "config", "simulationParams"), { whatsappPhone: "5491123214014" });
    await (role === "admin" ? assertSucceeds(write) : assertFails(write));
    await env.withSecurityRulesDisabled(async (context) => setDoc(doc(context.firestore(), "clientes", "request"), { cuil: "27123456789", estado: "pendiente", timestamp: 1 }));
    await assertFails(deleteDoc(doc(db, "clientes", "request")));
  });
}
