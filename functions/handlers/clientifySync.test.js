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
    async update(fields) {
      const clientify = {};
      for (const [path, value] of Object.entries(fields)) {
        assert.match(path, /^clientify\.[a-zA-Z]+$/);
        clientify[path.slice("clientify.".length)] = value;
      }
      writes.push({ value: { clientify } });
      state.clientify = { ...state.clientify, ...clientify };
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
  const fixture = createSnapshot({
    cuil: "27123456789",
    estado: "aceptada",
    monto: 1000,
    clientify: { note: "preserve" },
  });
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
  assert.equal(fixture.state.clientify.note, "preserve");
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

test("skips QA without loading secrets, sending to the CRM or writing status", async () => {
  for (const phase of ["event", "refresh"]) {
    const fixture = createSnapshot({ email: "qa@example.invalid" });
    if (phase === "refresh") fixture.snapshot.data = () => ({ email: "other@example.org" });
    const handler = createClientifySyncHandler({
      fieldValue,
      logger,
      configLoader: () => assert.fail("unexpected config read"),
      sync: async () => assert.fail("unexpected CRM request"),
    });
    await handler(fixture.snapshot);
    assert.equal(fixture.writes.length, 0);
  }
});

test("a client-supplied QA marker alone does not skip synchronization", async () => {
  const fixture = createSnapshot({ email: "person@example.org", qaMarker: "spoof" });
  let calls = 0;
  const handler = createClientifySyncHandler({
    fieldValue,
    logger,
    configLoader: () => enabledConfig,
    sync: async () => {
      calls++;
      return { contactId: 1, attempts: 1 };
    },
  });
  await handler(fixture.snapshot);
  assert.equal(calls, 1);
});

test("never uses a deleted or unreadable solicitud for synchronization", async () => {
  const fixture = createSnapshot({ estado: "aceptada" });
  const handler = createClientifySyncHandler({
    fieldValue,
    logger,
    configLoader: () => enabledConfig,
    sync: async () => assert.fail("unexpected CRM request"),
  });
  fixture.snapshot.ref.get = async () => ({ exists: false });
  await handler(fixture.snapshot);
  fixture.snapshot.ref.get = async () => {
    throw new Error("refresh failed");
  };
  await assert.rejects(handler(fixture.snapshot), /refresh failed/);
  assert.equal(fixture.writes.length, 0);
});

test("a concurrent deletion before the pending update stops the CRM call", async () => {
  const fixture = createSnapshot({ estado: "aceptada" });
  let calls = 0;
  fixture.snapshot.ref.update = async () => {
    throw new Error("document missing");
  };
  const handler = createClientifySyncHandler({
    fieldValue,
    logger,
    configLoader: () => enabledConfig,
    sync: async () => {
      calls++;
    },
  });
  await assert.rejects(handler(fixture.snapshot), /document missing/);
  assert.equal(calls, 0);
});
