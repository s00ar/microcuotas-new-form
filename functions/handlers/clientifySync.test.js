"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const { ClientifyError } = require("../services/clientify");
const { createClientifySyncHandler } = require("./clientifySync");

const createSnapshot = (initialData) => {
  const state = { ...initialData };
  const writes = [];
  const ref = {
    async get() {
      return { exists: true, data: () => ({ ...state }) };
    },
    async set(value, options) {
      writes.push({ value, options });
      if (value.clientify) state.clientify = { ...value.clientify };
    },
  };
  return {
    snapshot: { id: "sol-1", ref, data: () => ({ ...state }) },
    state,
    writes,
  };
};

const fieldValue = { serverTimestamp: () => "server-timestamp" };
const logger = { info() {}, error() {}, warn() {} };
const enabledConfig = { enabled: true, apiKey: "secret", fieldIds: {}, marketingStatus: null };

test("records contactId and success without replacing the solicitud", async () => {
  const fixture = createSnapshot({ cuil: "27123456789", estado: "aceptada", monto: 1000 });
  const handler = createClientifySyncHandler({
    fieldValue,
    configLoader: () => enabledConfig,
    sync: async ({ onAttempt }) => {
      await onAttempt(1);
      return { contactId: 8001, attempts: 1, action: "created" };
    },
    logger,
  });

  await handler(fixture.snapshot, { params: { solicitudId: "sol-1" } });

  assert.equal(fixture.state.cuil, "27123456789");
  assert.equal(fixture.state.estado, "aceptada");
  assert.equal(fixture.state.clientify.status, "success");
  assert.equal(fixture.state.clientify.contactId, 8001);
  assert.equal(fixture.state.clientify.attempts, 1);
});

test("records a permanent auth error and preserves the Firestore request", async () => {
  const fixture = createSnapshot({ cuil: "27123456789", estado: "pendiente", bcra: { raw: true } });
  const handler = createClientifySyncHandler({
    fieldValue,
    configLoader: () => enabledConfig,
    sync: async ({ onAttempt }) => {
      await onAttempt(1);
      const error = new ClientifyError("Clientify HTTP 401", {
        code: "clientify_http_401",
        status: 401,
      });
      error.attempts = 1;
      throw error;
    },
    logger,
  });

  await handler(fixture.snapshot, { params: { solicitudId: "sol-1" } });

  assert.deepEqual(fixture.state.bcra, { raw: true });
  assert.equal(fixture.state.clientify.status, "error");
  assert.equal(fixture.state.clientify.attempts, 1);
  assert.equal(fixture.state.clientify.lastError.status, 401);
  assert.equal(JSON.stringify(fixture.writes).includes("secret"), false);
});

test("persists every retry attempt and final success", async () => {
  const fixture = createSnapshot({ cuil: "27123456789", estado: "rechazada" });
  const handler = createClientifySyncHandler({
    fieldValue,
    configLoader: () => enabledConfig,
    sync: async ({ onAttempt }) => {
      await onAttempt(1);
      await onAttempt(2);
      return { contactId: 8002, attempts: 2, action: "updated" };
    },
    logger,
  });

  await handler(fixture.snapshot, { params: { solicitudId: "sol-1" } });

  const pendingAttempts = fixture.writes
    .map((write) => write.value.clientify)
    .filter((clientify) => clientify.status === "pending")
    .map((clientify) => clientify.attempts);
  assert.deepEqual(pendingAttempts, [0, 1, 2]);
  assert.equal(fixture.state.clientify.status, "success");
  assert.equal(fixture.state.clientify.attempts, 2);
});

test("records conflict separately and never removes the request", async () => {
  const fixture = createSnapshot({ cuil: "27123456789", estado: "rechazada" });
  const handler = createClientifySyncHandler({
    fieldValue,
    configLoader: () => enabledConfig,
    sync: async ({ onAttempt }) => {
      await onAttempt(1);
      const error = new ClientifyError("ambiguous", {
        code: "clientify_contact_conflict",
        conflict: true,
      });
      error.attempts = 1;
      throw error;
    },
    logger,
  });

  await handler(fixture.snapshot, { params: { solicitudId: "sol-1" } });
  assert.equal(fixture.state.cuil, "27123456789");
  assert.equal(fixture.state.clientify.status, "conflict");
});

test("disabled mode performs no synchronization call", async () => {
  const fixture = createSnapshot({ cuil: "27123456789", estado: "pendiente" });
  let syncCalled = false;
  const handler = createClientifySyncHandler({
    fieldValue,
    configLoader: () => ({ ...enabledConfig, enabled: false }),
    sync: async () => {
      syncCalled = true;
    },
    logger,
  });

  await handler(fixture.snapshot, { params: { solicitudId: "sol-1" } });
  assert.equal(syncCalled, false);
  assert.equal(fixture.state.clientify.status, "disabled");
  assert.equal(fixture.state.clientify.attempts, 0);
});

test("duplicate delivery skips a solicitud already synchronized", async () => {
  const fixture = createSnapshot({
    cuil: "27123456789",
    estado: "aceptada",
    clientify: { status: "success", contactId: 9001, attempts: 1 },
  });
  let syncCalled = false;
  const handler = createClientifySyncHandler({
    fieldValue,
    configLoader: () => enabledConfig,
    sync: async () => {
      syncCalled = true;
    },
    logger,
  });

  await handler(fixture.snapshot, { params: { solicitudId: "sol-1" } });
  assert.equal(syncCalled, false);
  assert.equal(fixture.writes.length, 0);
});

for (const terms of [{ monto: 250000, cuotas: 2 }, { monto: 50000, cuotas: 6 }]) {
  test("replays historical terms " + JSON.stringify(terms), async () => {
    const fixture = createSnapshot({ ...terms, estado: "pendiente", clientify: { attempts: 1, status: "error" } });
    const handler = createClientifySyncHandler({
      fieldValue,
      logger,
      configLoader: () => enabledConfig,
      sync: async ({ solicitud, onAttempt }) => {
        assert.deepEqual({ monto: solicitud.monto, cuotas: solicitud.cuotas }, terms);
        await onAttempt(1);
        return { contactId: 123, attempts: 1, action: "updated" };
      },
    });
    await handler(fixture.snapshot);
    assert.equal(fixture.state.clientify.status, "success");
    assert.equal(fixture.state.clientify.attempts, 2);
  });
}
