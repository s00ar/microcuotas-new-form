"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  CLIENTIFY_ESTADO_MAP,
  ClientifyError,
  buildClientifyPayload,
  createClientifyClient,
  loadClientifyConfig,
  publicError,
  syncSolicitudWithClientify,
} = require("./clientify");

const response = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (body === undefined ? "" : JSON.stringify(body)),
});

const baseConfig = () =>
  loadClientifyConfig({
    CLIENTIFY_SYNC_ENABLED: "true",
    CLIENTIFY_API_KEY: "super-secret-key",
    CLIENTIFY_FIELD_CUIL: "101",
    CLIENTIFY_FIELD_MONTO: "102",
    CLIENTIFY_FIELD_CUOTAS: "103",
    CLIENTIFY_FIELD_FECHA_NACIMIENTO: "104",
    CLIENTIFY_FIELD_ESTADO: "105",
    CLIENTIFY_FIELD_MOTIVO_RECHAZO: "106",
    CLIENTIFY_FIELD_RESULTADO: "107",
    CLIENTIFY_FIELD_ORIGEN: "108",
    CLIENTIFY_FIELD_SOLICITUD_ID: "109",
  });

const solicitud = {
  nombre: "Ada",
  apellido: "Lovelace",
  email: "ADA@example.com",
  telefono: "11 4000-1234",
  cuil: "27123456789",
  monto: 900000,
  cuotas: 12,
  fechaNacimiento: "1990-01-02",
  estado: "aceptada",
  resultadoEvaluacionCodigo: 5,
  resultadoEvaluacionDescripcion: "Aprobado",
  origen: "paso5",
};

const silentLogger = { info() {}, error() {}, warn() {} };

test("builds documented custom_fields and maps all Microcuotas states", () => {
  const config = baseConfig();
  for (const [estado, label] of Object.entries(CLIENTIFY_ESTADO_MAP)) {
    const payload = buildClientifyPayload(
      "solicitud-123",
      { ...solicitud, estado },
      config,
      { forCreate: true }
    );
    assert.equal(payload.first_name, "Ada");
    assert.equal(payload.last_name, "Lovelace");
    assert.equal(payload.email, "ada@example.com");
    assert.deepEqual(
      payload.custom_fields.find((field) => field.field_id === 105),
      { field_id: 105, value: label }
    );
    assert.deepEqual(
      payload.custom_fields.find((field) => field.field_id === 109),
      { field_id: 109, value: "solicitud-123" }
    );
  }
});

test("creates a contact when no exact Clientify contact exists", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (options.method === "POST") return response(201, { id: 7001 });
    return response(200, { count: 0, results: [] });
  };

  const result = await syncSolicitudWithClientify({
    solicitudId: "sol-new",
    solicitud,
    config: baseConfig(),
    fetchImpl,
    sleepImpl: async () => {},
    logger: silentLogger,
  });

  assert.deepEqual(result, {
    status: "success",
    attempts: 1,
    contactId: 7001,
    action: "created",
  });
  assert.equal(calls.filter((call) => call.options.method === "POST").length, 1);
  assert.equal(calls.filter((call) => call.options.method === "PUT").length, 0);
  const createBody = JSON.parse(calls.find((call) => call.options.method === "POST").options.body);
  assert.equal(createBody.bcra, undefined);
  assert.equal(createBody.bcraHistorico, undefined);
});

test("updates an existing exact email match without creating a duplicate", async () => {
  const calls = [];
  const contact = { id: 7002, email: "ada@example.com", phone: "+54 11 4000-1234" };
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (options.method === "PUT") return response(200, { id: 7002 });
    return response(200, { count: 1, results: [contact] });
  };

  const result = await syncSolicitudWithClientify({
    solicitudId: "sol-existing",
    solicitud,
    config: baseConfig(),
    fetchImpl,
    sleepImpl: async () => {},
    logger: silentLogger,
  });

  assert.equal(result.action, "updated");
  assert.equal(result.contactId, 7002);
  assert.equal(calls.filter((call) => call.options.method === "POST").length, 0);
  assert.equal(calls.filter((call) => call.options.method === "PUT").length, 1);
});

test("retries transient errors but never retries a 401", async (t) => {
  await t.test("503", async () => {
    let callCount = 0;
    const attempts = [];
    const fetchImpl = async (_url, options) => {
      callCount += 1;
      if (callCount === 1) return response(503, { detail: "unavailable" });
      if (options.method === "POST") return response(201, { id: 7003 });
      return response(200, { results: [] });
    };

    const result = await syncSolicitudWithClientify({
      solicitudId: "sol-retry",
      solicitud,
      config: baseConfig(),
      fetchImpl,
      sleepImpl: async () => {},
      onAttempt: async (attempt) => attempts.push(attempt),
      logger: silentLogger,
    });
    assert.equal(result.attempts, 2);
    assert.deepEqual(attempts, [1, 2]);
  });

  await t.test("401", async () => {
    const logged = [];
    const logger = {
      info(message, details) {
        logged.push({ message, details });
      },
      error(message, details) {
        logged.push({ message, details });
      },
    };
    let callCount = 0;
    await assert.rejects(
      syncSolicitudWithClientify({
        solicitudId: "sol-auth",
        solicitud,
        config: baseConfig(),
        fetchImpl: async () => {
          callCount += 1;
          return response(401, { detail: "invalid token super-secret-key" });
        },
        sleepImpl: async () => {},
        logger,
      }),
      (error) => error.status === 401 && error.retryable === false && error.attempts === 1
    );
    assert.equal(callCount, 1);
    assert.equal(JSON.stringify(logged).includes("super-secret-key"), false);
  });
});

test("checks again after an uncertain create failure instead of posting twice", async () => {
  const calls = [];
  let sequence = 0;
  const createdContact = { id: 7004, email: "ada@example.com", phone: "1140001234" };
  const fetchImpl = async (_url, options) => {
    calls.push(options.method);
    sequence += 1;
    if (sequence <= 2) return response(200, { results: [] });
    if (sequence === 3) throw new Error("socket closed after write");
    if (options.method === "GET") return response(200, { results: [createdContact] });
    return response(200, { id: 7004 });
  };

  const result = await syncSolicitudWithClientify({
    solicitudId: "sol-uncertain",
    solicitud,
    config: baseConfig(),
    fetchImpl,
    sleepImpl: async () => {},
    logger: silentLogger,
  });

  assert.equal(result.contactId, 7004);
  assert.equal(result.action, "updated");
  assert.equal(calls.filter((method) => method === "POST").length, 1);
});

test("marks ambiguous identities as conflicts and does not write", async () => {
  const calls = [];
  const fetchImpl = async (_url, options) => {
    calls.push(options.method);
    return response(200, {
      results: [
        { id: 1, email: "ada@example.com", phone: "1140001234" },
        { id: 2, email: "ada@example.com", phone: "1140001234" },
      ],
    });
  };

  await assert.rejects(
    syncSolicitudWithClientify({
      solicitudId: "sol-conflict",
      solicitud,
      config: baseConfig(),
      fetchImpl,
      sleepImpl: async () => {},
      logger: silentLogger,
    }),
    (error) => error.conflict === true && error.attempts === 1
  );
  assert.equal(calls.includes("POST"), false);
  assert.equal(calls.includes("PUT"), false);
});

test("classifies request timeouts as transient without exposing the API key", async () => {
  const client = createClientifyClient({
    apiKey: "super-secret-key",
    timeoutMs: 1,
    fetchImpl: (_url, options) =>
      new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      }),
  });

  await assert.rejects(client.listClientifyCustomFields(), (error) => {
    const safe = publicError(error);
    return error.retryable && safe.code === "clientify_timeout" && !JSON.stringify(safe).includes("super-secret-key");
  });
});

test("classifies documented HTTP failures for bounded retry decisions", async () => {
  for (const status of [429, 500, 502, 503, 504]) {
    const client = createClientifyClient({
      apiKey: "key",
      fetchImpl: async () => response(status, { detail: "failure" }),
    });
    await assert.rejects(client.listClientifyCustomFields(), (error) => {
      return error.status === status && error.retryable === true;
    });
  }

  for (const status of [400, 401, 404]) {
    const client = createClientifyClient({
      apiKey: "key",
      fetchImpl: async () => response(status, { detail: "failure" }),
    });
    await assert.rejects(client.listClientifyCustomFields(), (error) => {
      return error.status === status && error.retryable === false && error.conflict === false;
    });
  }

  const conflictClient = createClientifyClient({
    apiKey: "key",
    fetchImpl: async () => response(409, { detail: "conflict" }),
  });
  await assert.rejects(
    conflictClient.listClientifyCustomFields(),
    (error) => error.status === 409 && error.retryable === false && error.conflict === true
  );
});

test("does no HTTP work when synchronization is disabled", async () => {
  let called = false;
  const result = await syncSolicitudWithClientify({
    solicitudId: "sol-disabled",
    solicitud,
    config: { ...baseConfig(), enabled: false },
    fetchImpl: async () => {
      called = true;
      return response(500);
    },
    logger: silentLogger,
  });
  assert.equal(result.status, "disabled");
  assert.equal(called, false);
});

test("rejects unsafe synchronization when both email and phone are absent", async () => {
  await assert.rejects(
    syncSolicitudWithClientify({
      solicitudId: "sol-no-identity",
      solicitud: { ...solicitud, email: null, telefono: null, estado: "rechazada" },
      config: baseConfig(),
      logger: silentLogger,
    }),
    (error) => error instanceof ClientifyError && error.code === "clientify_missing_identity"
  );
});
