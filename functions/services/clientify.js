"use strict";

const CLIENTIFY_BASE_URL = "https://api-plus.clientify.com/v2";
const TRANSIENT_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);
const DEFAULT_TIMEOUT_MS = 10000;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAYS_MS = [500, 1500];

const CLIENTIFY_ESTADO_MAP = Object.freeze({
  aceptada: "Preaprobada",
  pendiente: "Pendiente",
  rechazada: "Rechazada",
});

const CUSTOM_FIELD_DEFINITIONS = Object.freeze([
  ["CLIENTIFY_FIELD_CUIL", "cuil"],
  ["CLIENTIFY_FIELD_MONTO", "monto"],
  ["CLIENTIFY_FIELD_CUOTAS", "cuotas"],
  ["CLIENTIFY_FIELD_FECHA_NACIMIENTO", "fechaNacimiento"],
  ["CLIENTIFY_FIELD_ESTADO", "estadoClientify"],
  ["CLIENTIFY_FIELD_MOTIVO_RECHAZO", "motivoRechazo"],
  ["CLIENTIFY_FIELD_RESULTADO", "resultadoEvaluacion"],
  ["CLIENTIFY_FIELD_ORIGEN", "origen"],
  ["CLIENTIFY_FIELD_SOLICITUD_ID", "solicitudId"],
]);

class ClientifyError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "ClientifyError";
    this.code = options.code || "clientify_error";
    this.status = options.status ?? null;
    this.retryable = Boolean(options.retryable);
    this.conflict = Boolean(options.conflict);
  }
}

const sleep = (delayMs) => new Promise((resolve) => setTimeout(resolve, delayMs));

const hasValue = (value) => value !== undefined && value !== null && value !== "";

const normalizeEmail = (value) => String(value || "").trim().toLowerCase();

const normalizePhone = (value) => {
  let digits = String(value || "").replace(/\D/g, "");
  const prefixes = ["549", "54", "15", "0"];
  let removed = true;
  while (digits.length > 10 && removed) {
    removed = false;
    for (const prefix of prefixes) {
      if (digits.startsWith(prefix) && digits.length - prefix.length >= 10) {
        digits = digits.slice(prefix.length);
        removed = true;
        break;
      }
    }
  }
  return digits;
};

const parseOptionalInteger = (name, value) => {
  if (!hasValue(value)) {
    return null;
  }
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isSafeInteger(parsed) || String(parsed) !== String(value).trim()) {
    throw new ClientifyError(`Invalid numeric configuration: ${name}`, {
      code: "clientify_invalid_config",
    });
  }
  return parsed;
};

const parseEnabled = (value) => String(value || "").trim().toLowerCase() === "true";

const loadClientifyConfig = (env = process.env) => {
  const enabled = parseEnabled(env.CLIENTIFY_SYNC_ENABLED);
  const fieldIds = {};
  for (const [envName] of CUSTOM_FIELD_DEFINITIONS) {
    fieldIds[envName] = enabled ? parseOptionalInteger(envName, env[envName]) : null;
  }

  const marketingStatus = enabled
    ? parseOptionalInteger("CLIENTIFY_MARKETING_STATUS", env.CLIENTIFY_MARKETING_STATUS)
    : null;

  return {
    enabled,
    apiKey: String(env.CLIENTIFY_API_KEY || "").trim(),
    marketingStatus,
    autoassignmentUsers: String(env.CLIENTIFY_AUTOASSIGNMENT_USERS || "").trim(),
    fieldIds,
  };
};

const buildResultadoEvaluacion = (solicitud = {}) => {
  const codigo = solicitud.resultadoEvaluacionCodigo;
  const descripcion = solicitud.resultadoEvaluacionDescripcion;
  if (!hasValue(codigo)) {
    return hasValue(descripcion) ? descripcion : null;
  }
  return hasValue(descripcion) ? `${codigo} - ${descripcion}` : String(codigo);
};

const buildCustomFields = (solicitudId, solicitud = {}, config) => {
  const values = {
    cuil: solicitud.cuil,
    monto: solicitud.monto,
    cuotas: solicitud.cuotas,
    fechaNacimiento: solicitud.fechaNacimiento,
    estadoClientify: CLIENTIFY_ESTADO_MAP[solicitud.estado] || solicitud.estado,
    motivoRechazo: solicitud.motivoRechazo,
    resultadoEvaluacion: buildResultadoEvaluacion(solicitud),
    origen: solicitud.origen,
    solicitudId,
  };

  return CUSTOM_FIELD_DEFINITIONS.flatMap(([envName, sourceName]) => {
    const fieldId = config.fieldIds[envName];
    const value = values[sourceName];
    if (!fieldId || !hasValue(value)) {
      return [];
    }
    return [{ field_id: fieldId, value }];
  });
};

const buildClientifyPayload = (solicitudId, solicitud = {}, config, options = {}) => {
  const payload = {};
  const firstName = String(solicitud.nombre || solicitud.nombreCompleto || "").trim();
  const lastName = String(solicitud.apellido || "").trim();
  const email = normalizeEmail(solicitud.email);
  const phone = String(solicitud.telefono || "").trim();

  if (firstName) payload.first_name = firstName;
  if (lastName) payload.last_name = lastName;
  if (email) payload.email = email;
  if (phone) payload.phone = phone;

  const customFields = buildCustomFields(solicitudId, solicitud, config);
  if (customFields.length) payload.custom_fields = customFields;

  if (config.marketingStatus !== null) {
    payload.marketing_status = config.marketingStatus;
  }

  if (options.forCreate && config.autoassignmentUsers) {
    payload.assignment_type = "basic";
    payload.autoassignment_users = config.autoassignmentUsers;
  }

  return payload;
};

const extractContactEmails = (contact = {}) => {
  const values = [contact.email];
  if (Array.isArray(contact.emails)) {
    values.push(...contact.emails.map((entry) => entry?.email));
  }
  return values.map(normalizeEmail).filter(Boolean);
};

const extractContactPhones = (contact = {}) => {
  const values = [contact.phone];
  if (Array.isArray(contact.phones)) {
    values.push(...contact.phones.map((entry) => entry?.phone));
  }
  return values.map(normalizePhone).filter(Boolean);
};

const publicError = (error) => ({
  code: error?.code || "clientify_error",
  status: error?.status ?? null,
  message: error?.message || "Clientify synchronization failed",
  retryable: Boolean(error?.retryable),
});

const createClientifyClient = ({
  apiKey,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  baseUrl = CLIENTIFY_BASE_URL,
} = {}) => {
  if (typeof fetchImpl !== "function") {
    throw new ClientifyError("Fetch implementation is unavailable", {
      code: "clientify_fetch_unavailable",
    });
  }

  const request = async (path, options = {}) => {
    if (!apiKey) {
      throw new ClientifyError("CLIENTIFY_API_KEY is not configured", {
        code: "clientify_missing_api_key",
      });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${baseUrl}${path}`, {
        method: options.method || "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Token ${apiKey}`,
          ...(options.body ? { "Content-Type": "application/json" } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      let responseBody = null;
      const responseText = await response.text();
      if (responseText) {
        try {
          responseBody = JSON.parse(responseText);
        } catch (_error) {
          responseBody = null;
        }
      }

      if (!response.ok) {
        throw new ClientifyError(`Clientify HTTP ${response.status}`, {
          code: `clientify_http_${response.status}`,
          status: response.status,
          retryable: TRANSIENT_HTTP_STATUSES.has(response.status),
          conflict: response.status === 409,
        });
      }

      return responseBody;
    } catch (error) {
      if (error instanceof ClientifyError) {
        throw error;
      }
      if (error?.name === "AbortError") {
        throw new ClientifyError("Clientify request timed out", {
          code: "clientify_timeout",
          retryable: true,
        });
      }
      throw new ClientifyError("Clientify network request failed", {
        code: "clientify_network_error",
        retryable: true,
      });
    } finally {
      clearTimeout(timeoutId);
    }
  };

  const findExactMatches = async (query, type, normalizedValue) => {
    if (!normalizedValue) return [];
    const params = new URLSearchParams({
      query,
      fields: "id,email,phone,emails,phones",
      page_size: "100",
    });
    const response = await request(`/contacts/?${params.toString()}`);
    const contacts = Array.isArray(response?.results)
      ? response.results
      : Array.isArray(response)
        ? response
        : [];
    return contacts.filter((contact) => {
      const values = type === "email" ? extractContactEmails(contact) : extractContactPhones(contact);
      return values.includes(normalizedValue);
    });
  };

  const findClientifyContact = async ({ email, phone }) => {
    const normalizedEmail = normalizeEmail(email);
    const normalizedPhone = normalizePhone(phone);
    const emailMatches = normalizedEmail
      ? await findExactMatches(normalizedEmail, "email", normalizedEmail)
      : [];
    const phoneMatches = normalizedPhone
      ? await findExactMatches(String(phone), "phone", normalizedPhone)
      : [];

    if (emailMatches.length > 1 || phoneMatches.length > 1) {
      throw new ClientifyError("Multiple exact Clientify contacts found", {
        code: "clientify_contact_conflict",
        conflict: true,
      });
    }

    const emailContact = emailMatches[0] || null;
    const phoneContact = phoneMatches[0] || null;
    if (emailContact && phoneContact && String(emailContact.id) !== String(phoneContact.id)) {
      throw new ClientifyError("Email and phone belong to different Clientify contacts", {
        code: "clientify_identity_conflict",
        conflict: true,
      });
    }
    return emailContact || phoneContact;
  };

  const createClientifyContact = (payload) => request("/contacts/", { method: "POST", body: payload });

  const updateClientifyContact = (contactId, payload) =>
    request(`/contacts/${encodeURIComponent(contactId)}/`, { method: "PUT", body: payload });

  const listClientifyCustomFields = () => request("/custom-fields/?object_type=contacts");

  return {
    findClientifyContact,
    createClientifyContact,
    updateClientifyContact,
    listClientifyCustomFields,
  };
};

const syncSolicitudWithClientify = async ({
  solicitudId,
  solicitud,
  config,
  fetchImpl = globalThis.fetch,
  sleepImpl = sleep,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  onAttempt = async () => {},
  logger = console,
}) => {
  if (!config.enabled) {
    return { status: "disabled", attempts: 0, contactId: null, action: "skipped" };
  }
  if (!config.apiKey) {
    throw new ClientifyError("CLIENTIFY_API_KEY is not configured", {
      code: "clientify_missing_api_key",
    });
  }
  if (!normalizeEmail(solicitud.email) && !normalizePhone(solicitud.telefono)) {
    throw new ClientifyError("Solicitud has no email or phone for idempotent synchronization", {
      code: "clientify_missing_identity",
    });
  }

  const client = createClientifyClient({ apiKey: config.apiKey, fetchImpl });
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    await onAttempt(attempt);
    logger.info("Clientify sync started", { solicitudId, attempt });
    try {
      const contact = await client.findClientifyContact({
        email: solicitud.email,
        phone: solicitud.telefono,
      });

      if (contact) {
        const contactId = contact.id;
        logger.info("Clientify contact found", { solicitudId, contactId, attempt });
        const payload = buildClientifyPayload(solicitudId, solicitud, config, { forCreate: false });
        const updated = await client.updateClientifyContact(contactId, payload);
        const resolvedId = updated?.id ?? contactId;
        logger.info("Clientify contact updated", { solicitudId, contactId: resolvedId, attempt });
        return { status: "success", attempts: attempt, contactId: resolvedId, action: "updated" };
      }

      const payload = buildClientifyPayload(solicitudId, solicitud, config, { forCreate: true });
      const created = await client.createClientifyContact(payload);
      if (!created?.id) {
        throw new ClientifyError("Clientify response did not include a contact id", {
          code: "clientify_missing_contact_id",
        });
      }
      logger.info("Clientify contact created", {
        solicitudId,
        contactId: created.id,
        attempt,
      });
      return { status: "success", attempts: attempt, contactId: created.id, action: "created" };
    } catch (error) {
      lastError = error;
      logger.error("Clientify sync failed", {
        solicitudId,
        status: error?.status ?? null,
        code: error?.code || "clientify_error",
        attempt,
        retryable: Boolean(error?.retryable),
      });
      if (!error?.retryable || attempt >= maxAttempts) {
        error.attempts = attempt;
        throw error;
      }
      const delayMs = retryDelaysMs[Math.min(attempt - 1, retryDelaysMs.length - 1)] || 0;
      await sleepImpl(delayMs);
    }
  }

  throw lastError;
};

module.exports = {
  CLIENTIFY_BASE_URL,
  CLIENTIFY_ESTADO_MAP,
  ClientifyError,
  buildClientifyPayload,
  buildCustomFields,
  createClientifyClient,
  loadClientifyConfig,
  normalizeEmail,
  normalizePhone,
  publicError,
  syncSolicitudWithClientify,
};
