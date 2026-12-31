"use strict";

const { test, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const admin = require("firebase-admin");

const emulatorAvailable = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (emulatorAvailable && !admin.apps.length) {
  admin.initializeApp({ projectId: "demo-microcuotas" });
}
const db = emulatorAvailable ? admin.firestore() : null;
const identity = emulatorAvailable ? require("./identity") : null;
const skipOptions = emulatorAvailable ? {} : { skip: "Requires FIRESTORE_EMULATOR_HOST" };
beforeEach(async () => {
  if (!emulatorAvailable) return;
  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  const response = await fetch(
    `http://${emulatorHost}/emulator/v1/projects/demo-microcuotas/databases/(default)/documents`,
    { method: "DELETE" }
  );
  if (!response.ok) throw new Error(`Could not reset Firestore emulator (${response.status}).`);
});
after(async () => {
  await Promise.all(admin.apps.map((app) => app.delete()));
});
const uid = (prefix) => prefix + "_" + crypto.randomUUID().replace(/-/g, "");
const contextFor = (role, id = uid("user")) => ({ auth: { uid: id, token: { role } } });
const seedRole = async (context) => {
  await db.collection("users").doc(context.auth.uid).set({ uid: context.auth.uid, role: context.auth.token.role });
};
const makeSolicitud = (overrides = {}) => ({
  cuil: "27123456789",
  nombre: "Ana",
  apellido: "Pérez",
  nombreCompleto: "Ana Pérez",
  email: "ana_" + crypto.randomUUID().slice(0, 8) + "@example.test",
  telefono: "1122334455",
  fechaNacimiento: "1990-05-10",
  estado: "pendiente",
  cuotas: 12,
  monto: 250000,
  timestamp: admin.firestore.Timestamp.now(),
  ...overrides,
});

test("Report transaction preserves the solicitud, propagates all identifiers, records source/reason/date and is idempotent", skipOptions, async () => {
  const role = contextFor("report");
  await seedRole(role);
  const solicitudId = uid("request");
  const original = makeSolicitud();
  await db.collection("clientes").doc(solicitudId).set(original);

  const first = await identity.blockSolicitudesFromReport({
    solicitudIds: [solicitudId],
    reason: "Coincidencia confirmada por revisión",
  }, role);
  assert.equal(first.results[0].status, "blocked");
  const contactId = "report_" + solicitudId;
  const contact = (await db.collection("blockedContacts").doc(contactId).get()).data();
  assert.equal(contact.active, true);
  assert.equal(contact.reason, "Coincidencia confirmada por revisión");
  assert.equal(contact.origin, "manual");
  assert.equal(contact.source, "report");
  assert.equal(contact.solicitudId, solicitudId);
  assert.ok(contact.eventAt instanceof admin.firestore.Timestamp);
  assert.deepEqual(new Set(Object.keys(contact).filter((key) => ["nombre", "email", "telefono", "cuil"].includes(key))),
    new Set(["nombre", "email", "telefono", "cuil"]));

  const persistedSolicitud = (await db.collection("clientes").doc(solicitudId).get()).data();
  assert.equal(persistedSolicitud.nombreCompleto, original.nombreCompleto);
  assert.equal(persistedSolicitud.email, original.email);
  assert.equal(persistedSolicitud.blockedContactId, contactId);
  assert.equal(persistedSolicitud.blockReason, contact.reason);
  assert.ok(persistedSolicitud.blockedAt instanceof admin.firestore.Timestamp);

  for (const identifierId of contact.identifierIds) {
    const index = (await db.collection("blockedIdentifiers").doc(identifierId).get()).data();
    assert.equal(index.active, true);
    assert.ok(index.contactIds.includes(contactId));
  }
  assert.equal((await db.collection("antifraudEvents").where("blockedContactId", "==", contactId).get()).size, 1);

  const second = await identity.blockSolicitudesFromReport({
    solicitudIds: [solicitudId],
    reason: "Otro motivo que no debe reemplazar el primero",
  }, role);
  assert.equal(second.results[0].status, "already_blocked");
  assert.equal((await db.collection("antifraudEvents").where("blockedContactId", "==", contactId).get()).size, 1);
});

test("concurrent Report calls create one block and do not reactivate an administratively revoked contact", skipOptions, async () => {
  const reportRole = contextFor("report");
  const adminRole = contextFor("admin");
  await Promise.all([seedRole(reportRole), seedRole(adminRole)]);
  const solicitudId = uid("request");
  await db.collection("clientes").doc(solicitudId).set(makeSolicitud());

  const calls = await Promise.all([
    identity.blockSolicitudesFromReport({ solicitudIds: [solicitudId], reason: "Revisión manual válida" }, reportRole),
    identity.blockSolicitudesFromReport({ solicitudIds: [solicitudId], reason: "Revisión manual válida" }, reportRole),
  ]);
  assert.equal(calls.flatMap((item) => item.results).filter((item) => item.status === "blocked").length, 1);

  const contactId = "report_" + solicitudId;
  const contactBeforeRevoke = (await db.collection("blockedContacts").doc(contactId).get()).data();
  const eventAtBeforeRevoke = contactBeforeRevoke.eventAt.toMillis();
  await identity.manageBlockedContact({
    action: "update", id: contactId,
    contact: { ...contactBeforeRevoke, reason: "Revisión administrativa" },
  }, adminRole);
  const edited = (await db.collection("blockedContacts").doc(contactId).get()).data();
  assert.equal(edited.solicitudId, solicitudId);
  assert.equal(edited.eventAt.toMillis(), eventAtBeforeRevoke);
  assert.equal(edited.reason, "Revisión administrativa");
  await identity.manageBlockedContact({ action: "revoke", id: contactId }, adminRole);
  const revoked = (await db.collection("blockedContacts").doc(contactId).get()).data();
  assert.equal(revoked.active, false);
  assert.equal(revoked.eventAt.toMillis(), eventAtBeforeRevoke);

  const afterRevoke = await identity.blockSolicitudesFromReport({
    solicitudIds: [solicitudId],
    reason: "No reactivar el bloqueo revocado",
  }, reportRole);
  assert.equal(afterRevoke.results[0].status, "previously_revoked");
  assert.equal((await db.collection("blockedContacts").doc(contactId).get()).data().active, false);
});

test("fails atomically when one solicitud in a bulk block is missing", skipOptions, async () => {
  const role = contextFor("admin");
  await seedRole(role);
  const solicitudId = uid("request");
  await db.collection("clientes").doc(solicitudId).set(makeSolicitud());
  await assert.rejects(
    () => identity.blockSolicitudesFromReport({
      solicitudIds: [solicitudId, uid("missing")],
      reason: "Revisión manual válida",
    }, role),
    (error) => error.code === "not-found"
  );
  assert.equal((await db.collection("clientes").doc(solicitudId).get()).data().blockedContactId, undefined);
  assert.equal((await db.collection("blockedContacts").doc("report_" + solicitudId).get()).exists, false);
});

test("rejects users without admin/report role and rejects invalid age or missing ownership confirmation", skipOptions, async () => {
  const userRole = contextFor("user");
  await seedRole(userRole);
  const solicitudId = uid("request");
  await db.collection("clientes").doc(solicitudId).set(makeSolicitud());
  await assert.rejects(
    () => identity.blockSolicitudesFromReport({ solicitudIds: [solicitudId], reason: "Revisión manual válida" }, userRole),
    (error) => error.code === "permission-denied"
  );
  await assert.rejects(
    () => identity.submitSolicitud(makeSolicitud({ fechaNacimiento: "2999-01-01", titularidadConfirmada: true })),
    (error) => error.details?.reason === "age_out_of_range"
  );
  await assert.rejects(
    () => identity.submitSolicitud(makeSolicitud({ titularidadConfirmada: false })),
    (error) => error.details?.reason === "ownership_not_confirmed"
  );
});

test("the former synthetic CUIL follows the same 30-day window", skipOptions, async () => {
  const payload = makeSolicitud({ cuil: "20303948091", titularidadConfirmada: true });
  await identity.submitSolicitud(payload);
  await assert.rejects(() => identity.submitSolicitud(payload), error => error.details?.reason === "recent_cuil");
});

test("concurrent requests sharing an identifier cannot both be accepted", skipOptions, async () => {
  const sharedEmail = uid("shared") + "@example.test";
  const firstPayload = makeSolicitud({ cuil: "27123456789", email: sharedEmail, nombre: "Ana", nombreCompleto: "Ana Pérez", titularidadConfirmada: true });
  const secondPayload = makeSolicitud({ cuil: "27234567890", email: sharedEmail, nombre: "Eva", nombreCompleto: "Eva Gómez", titularidadConfirmada: true });
  const outcomes = await Promise.allSettled([
    identity.submitSolicitud(firstPayload),
    identity.submitSolicitud(secondPayload),
  ]);
  const created = outcomes.filter((item) => item.status === "fulfilled");
  const rejected = outcomes.filter((item) => item.status === "rejected");
  const outcomeSummary = outcomes.map((item) => item.status === "fulfilled"
    ? { status: item.status, outcome: item.value.outcome }
    : { status: item.status, code: item.reason.code, details: item.reason.details });
  assert.equal(created.length, 1, JSON.stringify(outcomeSummary));
  assert.equal(rejected.length, 1, JSON.stringify(outcomeSummary));
  assert.equal(rejected[0].reason.details?.reason, "blocked_contact");

  const blockedEmail = "email_" + crypto.createHash("sha256").update("email:" + sharedEmail).digest("hex");
  const index = (await db.collection("blockedIdentifiers").doc(blockedEmail).get()).data();
  assert.equal(index.active, true);
  for (const contactId of index.contactIds) {
    const contact = (await db.collection("blockedContacts").doc(contactId).get()).data();
    assert.equal(contact.active, true);
    assert.ok(contact.reason);
  }
});

test("reintento de rechazo tras fallo y respuesta perdida", skipOptions, async () => {
  const payload = makeSolicitud({
    estado: "rechazada",
    bcraRequestId: crypto.randomUUID(),
    origen: "paso4_confirmacion",
    motivoRechazoCodigo: "bcra_mora_activa",
  });
  const clients = db.collection("clientes");
  // Firestore aborts the transaction for an unsupported field value.
  await assert.rejects(() => identity.submitSolicitud({ ...payload, invalid: undefined }), /undefined/);
  assert.equal((await clients.get()).size, 0);
  const responses = await Promise.all([identity.submitSolicitud(payload), identity.submitSolicitud(payload)]);
  const first = responses.find(row => row.outcome === "created");
  const replay = await identity.submitSolicitud(payload);
  const rows = await clients.get();
  assert.equal(rows.size, 1);
  assert.equal(rows.docs[0].id, first.applicationId);
  assert.equal(rows.docs[0].data().estado, "rechazada");
  assert.equal(replay.applicationId, first.applicationId);
  assert.equal(responses[0].applicationId, responses[1].applicationId);
  await assert.rejects(
    () => identity.submitSolicitud({ ...payload, bcraRequestId: crypto.randomUUID() }),
    error => error.details?.reason === "recent_cuil"
  );
});

test("loan limits apply before persistence while rejections remain auditable", skipOptions, async () => {
  const request = makeSolicitud({ titularidadConfirmada: true });
  for (const estado of ["pendiente", "aceptada"]) {
    for (const cuotas of [1, 2, 3.5, -3, 13, "3", null, undefined, true, [3]]) {
      await assert.rejects(
        identity.submitSolicitud({ ...request, estado, cuotas }),
        error => error.details?.reason === "invalid_loan"
      );
    }
    await assert.rejects(
      identity.submitSolicitud({ ...request, estado, monto: 100001 }),
      error => error.details?.reason === "invalid_loan"
    );
  }
  assert.equal((await db.collection("clientes").get()).size, 0);
  await identity.submitSolicitud({ ...request, estado: "rechazada", cuotas: null });
  const result = await db.collection("clientes").get();
  assert.equal(result.size, 1);
  assert.equal(result.docs[0].data().estado, "rechazada");
});

for (const cuotas of [3, 12]) {
  test(`preserves amount and ${cuotas} installments through Clientify mapping`, skipOptions, async () => {
    const { createClientifySyncHandler } = require("./handlers/clientifySync");
    const { buildClientifyPayload } = require("./services/clientify");
    await identity.submitSolicitud(makeSolicitud({
      cuotas, monto: 250000, estado: "aceptada", titularidadConfirmada: true,
    }));
    const event = (await db.collection("clientes").get()).docs[0];
    const handler = createClientifySyncHandler({
      fieldValue: admin.firestore.FieldValue,
      configLoader: () => ({
        enabled: true,
        fieldIds: { CLIENTIFY_FIELD_MONTO: 102, CLIENTIFY_FIELD_CUOTAS: 103 },
      }),
      logger: { info() {}, warn() {}, error() {} },
      sync: async ({ solicitudId, solicitud, config }) => {
        const payload = buildClientifyPayload(solicitudId, solicitud, config, { forCreate: true });
        assert.deepEqual(payload.custom_fields, [
          { field_id: 102, value: 250000 },
          { field_id: 103, value: cuotas },
        ]);
        return { contactId: 123, attempts: 1, action: "created" };
      },
    });
    await handler(event);
    assert.equal((await event.ref.get()).data().clientify.status, "success");
  });
}
