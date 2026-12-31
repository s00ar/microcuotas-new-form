const { validLoan } = require("./services/loan");
const functions = require("firebase-functions");
const admin = require("firebase-admin");
const crypto = require("crypto");
const { deriveConflictReason } = require("./services/conflictReason");
const { isAgeAllowed } = require("./services/age");

const db = admin.firestore();
const TYPES = ["nombre", "email", "telefono", "cuil"];
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

const text = (value) => String(value ?? "").trim();
const normalizeName = (value) =>
  text(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
const normalize = (type, value) => {
  if (type === "nombre") return normalizeName(value);
  if (type === "email") return text(value).toLowerCase();
  if (type === "telefono" || type === "cuil") return text(value).replace(/\D/g, "");
  return text(value);
};
const digest = (type, value) =>
  crypto.createHash("sha256").update(`${type}:${value}`).digest("hex");
const docId = (type, value) => `${type}_${digest(type, value)}`;
const mask = (type, value) => {
  if (type === "email") {
    const [local, domain = ""] = value.split("@");
    return `${local.slice(0, 2)}***@${domain}`;
  }
  if (type === "nombre") return value.split(" ").map((part) => `${part.slice(0, 1)}***`).join(" ");
  return value.length > 4 ? `${value.slice(0, 2)}***${value.slice(-2)}` : "***";
};

const normalizePayload = (raw = {}) => {
  const nombreCompleto = text(raw.nombreCompleto || `${text(raw.nombre)} ${text(raw.apellido)}`);
  return {
    ...raw,
    nombre: text(raw.nombre),
    apellido: text(raw.apellido),
    nombreCompleto,
    email: normalize("email", raw.email),
    telefono: normalize("telefono", raw.telefono),
    cuil: normalize("cuil", raw.cuil || raw.dni),
  };
};

const identifiersFor = (payload) => {
  const values = {
    nombre: normalize("nombre", payload.nombreCompleto),
    email: payload.email,
    telefono: payload.telefono,
    cuil: payload.cuil,
  };
  return TYPES.filter((type) => values[type]).map((type) => ({
    type,
    value: values[type],
    hash: digest(type, values[type]),
    id: docId(type, values[type]),
  }));
};

const conflictReason = (payload, identifiers, conflictingClaims, historicalConflicts, blockingContacts = []) => {
  const current = {
    nombre: normalize("nombre", payload.nombreCompleto),
    email: payload.email,
    telefono: payload.telefono,
    cuil: payload.cuil,
  };
  const priorIdentities = [];
  conflictingClaims.forEach((snap) => {
    const data = snap.data() || {};
    const values = { cuil: normalize("cuil", data.cuil) };
    (data.relatedIdentifiers || []).forEach((item) => {
      if (item?.type && item.value) values[item.type] = normalize(item.type, item.value);
    });
    priorIdentities.push({ values, matchedId: snap.id });
  });
  blockingContacts.forEach((snap) => {
    if (!snap.exists) return;
    const data = snap.data() || {};
    const values = {
      nombre: normalize("nombre", data.nombre),
      email: normalize("email", data.email),
      telefono: normalize("telefono", data.telefono),
      cuil: normalize("cuil", data.cuil),
    };
    identifiers.filter((item) => (data.identifierIds || []).includes(item.id)).forEach((item) => {
      priorIdentities.push({ values, matchedId: item.id });
    });
  });
  historicalConflicts.forEach((snap) => {
    const old = normalizePayload(snap.data());
    priorIdentities.push({
      values: {
        nombre: normalize("nombre", old.nombreCompleto),
        email: old.email,
        telefono: old.telefono,
        cuil: old.cuil,
      },
    });
  });

  return deriveConflictReason(current, identifiers, priorIdentities);
};

const publicBlockedError = () =>
  new functions.https.HttpsError(
    "failed-precondition",
    "No pudimos procesar la solicitud con los datos ingresados.",
    { reason: "blocked_contact" }
  );

const submitSolicitud = async (rawPayload) => {
  const payload = normalizePayload(rawPayload);
  if (!/^\d{11}$/.test(payload.cuil) || !["aceptada", "rechazada", "pendiente"].includes(payload.estado)) {
    throw new functions.https.HttpsError("invalid-argument", "La solicitud contiene datos inválidos.");
  }
  if (!isAgeAllowed(payload.fechaNacimiento).allowed) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      "La edad permitida para solicitar es de 30 a 70 años inclusive.",
      { reason: "age_out_of_range" }
    );
  }
  if (payload.estado !== "rechazada") {
    const hasContactData =
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email) &&
      /^\d{10}$/.test(payload.telefono) &&
      normalize("nombre", payload.nombreCompleto).length >= 3;
    if (!hasContactData) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Ingrese un nombre, correo electrónico y teléfono válidos.",
        { reason: "invalid_contact_data" }
      );
    }
    if (!hasContactData || payload.titularidadConfirmada !== true) {
      throw new functions.https.HttpsError(
        "failed-precondition",
        "Confirme que los datos de contacto pertenecen a la persona titular de la solicitud.",
        { reason: "ownership_not_confirmed" }
      );
    }
  }

  if (payload.estado !== "rechazada" && !validLoan(payload)) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "Seleccione un monto permitido y un plazo entero de 3 a 12 cuotas.",
      { reason: "invalid_loan" }
    );
  }

  const identifiers = identifiersFor(payload);
  // A lost response must replay only this rejection, before the recent-CUIL check.
  const retryable = payload.estado === "rechazada" && typeof payload.bcraRequestId === "string" &&
    payload.bcraRequestId.trim().length > 0;
  const clients = db.collection("clientes");
  const applicationRef = retryable
    ? clients.doc(crypto.createHash("sha256").update(JSON.stringify([
        payload.bcraRequestId, payload.cuil, payload.motivoRechazoCodigo, payload.origen,
      ])).digest("hex"))
    : clients.doc();
  const contactRef = db.collection("blockedContacts").doc();
  const blockRefs = identifiers.map((item) => db.collection("blockedIdentifiers").doc(item.id));
  const claimRefs = identifiers.map((item) => db.collection("identityClaims").doc(item.id));
  const now = admin.firestore.Timestamp.now();

  const result = await db.runTransaction(async (tx) => {
    if (retryable && (await tx.get(applicationRef)).exists) {
      return { outcome: "replayed", applicationId: applicationRef.id };
    }
    const historicalQueries = identifiers.map((item) => {
      const field = item.type === "nombre" ? "nombreCompleto" : item.type;
      const value = item.type === "nombre" ? payload.nombreCompleto : item.value;
      return db.collection("clientes").where(field, "==", value).limit(20);
    });
    const [snapshots, historicalSnaps] = await Promise.all([
      Promise.all([...blockRefs, ...claimRefs].map((ref) => tx.get(ref))),
      Promise.all(historicalQueries.map((query) => tx.get(query))),
    ]);
    const blockSnaps = snapshots.slice(0, blockRefs.length);
    const claimSnaps = snapshots.slice(blockRefs.length);
    const historicalDocs = new Map();
    historicalSnaps.forEach((snapshot) => snapshot.docs.forEach((item) => historicalDocs.set(item.id, item)));
    const historicalConflicts = [...historicalDocs.values()].filter(
      (item) => normalize("cuil", item.data()?.cuil) !== payload.cuil
    );
    const activeBlock = blockSnaps.some((snap) => snap.exists && snap.data()?.active !== false);
    const blockingContactIds = [...new Set(blockSnaps.flatMap((snap) => snap.data()?.active !== false ? (snap.data()?.contactIds || []) : []))];
    const blockingContacts = blockingContactIds.length
      ? await Promise.all(blockingContactIds.map((contactId) => tx.get(db.collection("blockedContacts").doc(contactId))))
      : [];
    const conflictingClaims = claimSnaps.filter(
      (snap) => snap.exists && snap.data()?.cuil && snap.data().cuil !== payload.cuil
    );
    const cuilClaimIndex = identifiers.findIndex((item) => item.type === "cuil");
    const cuilClaim = cuilClaimIndex >= 0 ? claimSnaps[cuilClaimIndex]?.data() : null;
    const historicalCuilDates = [...historicalDocs.values()]
      .filter((item) => normalize("cuil", item.data()?.cuil) === payload.cuil)
      .map((item) => item.data()?.timestamp?.toMillis?.() || 0);
    const lastUsedAt = Math.max(cuilClaim?.lastUsedAt?.toMillis?.() || 0, ...historicalCuilDates, 0);
    const recentCuil =
      lastUsedAt > 0 && now.toMillis() - lastUsedAt < THIRTY_DAYS_MS;

    if (recentCuil && !activeBlock && conflictingClaims.length === 0 && historicalConflicts.length === 0) {
      return { outcome: "recent" };
    }

    if (activeBlock || conflictingClaims.length || historicalConflicts.length) {
      const related = new Map(identifiers.map((item) => [item.id, item]));
      blockingContacts.forEach((snap) => {
        if (!snap.exists) return;
        identifiersFor(normalizePayload(snap.data())).forEach((item) => related.set(item.id, item));
      });
      conflictingClaims.forEach((snap) => {
        (snap.data()?.relatedIdentifiers || []).forEach((item) => {
          if (item?.id && item?.type && item?.hash) related.set(item.id, item);
        });
      });
      historicalConflicts.forEach((snap) => {
        identifiersFor(normalizePayload(snap.data())).forEach((item) => related.set(item.id, item));
      });
      const relatedIdentifiers = [...related.values()];
      const contactData = {
        nombre: payload.nombreCompleto || null,
        email: payload.email || null,
        telefono: payload.telefono || null,
        cuil: payload.cuil || null,
        reason: conflictReason(payload, identifiers, conflictingClaims, historicalConflicts, blockingContacts),
        origin: "automatic",
        active: true,
        identifierIds: relatedIdentifiers.map((item) => item.id),
        attemptedApplicationId: applicationRef.id,
        eventAt: now,
        createdAt: now,
        updatedAt: now,
      };
      tx.set(contactRef, contactData);
      relatedIdentifiers.forEach((item) => {
        const ref = db.collection("blockedIdentifiers").doc(item.id);
        tx.set(
          ref,
          {
            type: item.type,
            hash: item.hash,
            value: item.value || null,
            maskedValue: item.value ? mask(item.type, item.value) : null,
            active: true,
            contactIds: admin.firestore.FieldValue.arrayUnion(contactRef.id),
            updatedAt: now,
            createdAt: now,
          },
          { merge: true }
        );
      });
      tx.set(db.collection("antifraudEvents").doc(), {
        rule: contactData.reason,
        blockedContactId: contactRef.id,
        identifierHashes: relatedIdentifiers.map(({ type, hash }) => ({ type, hash })),
        createdAt: now,
      });
      return { outcome: "blocked" };
    }

    tx.set(applicationRef, { ...payload, timestamp: now });
    const relatedIdentifiers = identifiers.map(({ id, type, hash, value }) => ({ id, type, hash, value }));
    identifiers.forEach((item, index) => {
      tx.set(
        claimRefs[index],
        {
          type: item.type,
          hash: item.hash,
          cuil: payload.cuil,
          relatedIdentifiers,
          lastApplicationId: applicationRef.id,
          lastUsedAt: now,
          updatedAt: now,
        },
        { merge: true }
      );
    });
    return { outcome: "created", applicationId: applicationRef.id };
  });

  if (result.outcome === "blocked") throw publicBlockedError();
  if (result.outcome === "recent") {
    throw new functions.https.HttpsError("already-exists", "El CUIL ya registra una solicitud reciente.", {
      reason: "recent_cuil",
    });
  }
  return result;
};

const getRole = async (uid) => {
  const direct = await db.collection("users").doc(uid).get();
  if (direct.exists && direct.data()?.role) return direct.data().role;
  const query = await db.collection("users").where("uid", "==", uid).limit(1).get();
  return query.empty ? null : query.docs[0].data()?.role || null;
};

const assertRoles = async (context, allowedRoles) => {
  if (!context.auth?.uid) throw new functions.https.HttpsError("unauthenticated", "Autenticación requerida.");
  const role = await getRole(context.auth.uid);
  if (!allowedRoles.includes(role)) throw new functions.https.HttpsError("permission-denied", "Permisos insuficientes.");
};

const assertAdmin = (context) => assertRoles(context, ["admin"]);

const removeContactIdentifiers = async (tx, contactId, ids, now) => {
  const refs = ids.map((id) => db.collection("blockedIdentifiers").doc(id));
  const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));
  const remainingByIndex = snaps.map((snap) =>
    snap.exists ? (snap.data().contactIds || []).filter((id) => id !== contactId) : []
  );
  const remainingContactIds = [...new Set(remainingByIndex.flat())];
  const remainingContactRefs = remainingContactIds.map((id) => db.collection("blockedContacts").doc(id));
  const remainingContactSnaps = await Promise.all(remainingContactRefs.map((ref) => tx.get(ref)));
  const activeContactIds = new Set(
    remainingContactSnaps
      .filter((snap) => snap.exists && snap.data()?.active !== false)
      .map((snap) => snap.id)
  );
  snaps.forEach((snap, index) => {
    if (!snap.exists) return;
    const remainingActive = remainingByIndex[index].filter((id) => activeContactIds.has(id));
    if (remainingActive.length) {
      tx.update(refs[index], { contactIds: remainingActive, active: true, updatedAt: now });
    } else {
      tx.delete(refs[index]);
    }
  });
};

const manageBlockedContact = async (data, context) => {
  await assertAdmin(context);
  const action = text(data?.action);
  const id = text(data?.id);
  if (!["create", "update", "revoke"].includes(action)) {
    throw new functions.https.HttpsError("invalid-argument", "Acción inválida.");
  }
  if (action !== "create" && !id) {
    throw new functions.https.HttpsError("invalid-argument", "Indique el bloqueo que desea modificar.");
  }
  const ref = id ? db.collection("blockedContacts").doc(id) : db.collection("blockedContacts").doc();
  return db.runTransaction(async (tx) => {
    const oldSnap = action === "create" ? null : await tx.get(ref);
    if (action !== "create" && !oldSnap.exists) {
      throw new functions.https.HttpsError("not-found", "Registro inexistente.");
    }
    const oldData = oldSnap?.data() || {};
    const now = admin.firestore.Timestamp.now();
    const oldIds = oldData.identifierIds || [];

    if (action === "revoke") {
      if (oldData.active === false) return { id: ref.id, active: false, alreadyRevoked: true };
      await removeContactIdentifiers(tx, ref.id, oldIds, now);
      tx.update(ref, {
        active: false,
        revokedAt: now,
        revokedBy: context.auth.uid,
        updatedAt: now,
      });
      return { id: ref.id, active: false };
    }

    const payload = normalizePayload(data.contact || {});
    const identifiers = identifiersFor(payload);
    if (!identifiers.length) {
      throw new functions.https.HttpsError("invalid-argument", "Indique al menos un identificador.");
    }
    const active = action === "create" || oldData.active !== false;
    const nextIds = identifiers.map((item) => item.id);
    const idsToRemove = active ? oldIds.filter((oldId) => !nextIds.includes(oldId)) : oldIds;
    await removeContactIdentifiers(tx, ref.id, idsToRemove, now);
    tx.set(ref, {
      nombre: payload.nombreCompleto || null,
      email: payload.email || null,
      telefono: payload.telefono || null,
      cuil: payload.cuil || null,
      reason: text(data.contact?.reason) || oldData.reason || "Bloqueo manual",
      origin: oldData.origin || "manual",
      source: oldData.source || "admin",
      active,
      identifierIds: nextIds,
      eventAt: oldData.eventAt || oldData.createdAt || now,
      createdAt: oldData.createdAt || now,
      updatedAt: now,
      updatedBy: context.auth.uid,
    }, { merge: true });
    if (active) {
      identifiers.forEach((item) => tx.set(db.collection("blockedIdentifiers").doc(item.id), {
        type: item.type,
        hash: item.hash,
        value: item.value,
        maskedValue: mask(item.type, item.value),
        active: true,
        contactIds: admin.firestore.FieldValue.arrayUnion(ref.id),
        createdAt: now,
        updatedAt: now,
      }, { merge: true }));
    }
    return { id: ref.id, active };
  });
};

const blockSolicitudesFromReport = async (data, context) => {
  await assertRoles(context, ["admin", "report"]);
  const solicitudIds = [...new Set((Array.isArray(data?.solicitudIds) ? data.solicitudIds : [])
    .map((id) => text(id))
    .filter(Boolean))];
  const reason = text(data?.reason).replace(/\s+/g, " ").slice(0, 240);
  if (!solicitudIds.length || solicitudIds.length > 50) {
    throw new functions.https.HttpsError("invalid-argument", "Seleccione entre 1 y 50 solicitudes.");
  }
  if (reason.length < 5) {
    throw new functions.https.HttpsError("invalid-argument", "Indique un motivo específico de al menos 5 caracteres.");
  }

  const solicitudRefs = solicitudIds.map((id) => db.collection("clientes").doc(id));
  return db.runTransaction(async (tx) => {
    const solicitudSnaps = await Promise.all(solicitudRefs.map((ref) => tx.get(ref)));
    const missingIndex = solicitudSnaps.findIndex((snap) => !snap.exists);
    if (missingIndex >= 0) {
      throw new functions.https.HttpsError("not-found", "Una de las solicitudes ya no está disponible.");
    }

    const rows = solicitudSnaps.map((snap, index) => {
      const solicitud = snap.data() || {};
      const payload = normalizePayload(solicitud);
      const identifiers = identifiersFor(payload);
      if (!identifiers.length) {
        throw new functions.https.HttpsError("failed-precondition", "Una solicitud no tiene identificadores válidos para bloquear.");
      }
      const deterministicRef = db.collection("blockedContacts").doc("report_" + snap.id);
      const priorRef = solicitud.blockedContactId
        ? db.collection("blockedContacts").doc(String(solicitud.blockedContactId))
        : null;
      return {
        solicitudId: snap.id,
        solicitudRef: solicitudRefs[index],
        solicitud,
        payload,
        identifiers,
        deterministicRef,
        priorRef,
      };
    });

    const contactRefsByPath = new Map();
    rows.forEach((row) => {
      contactRefsByPath.set(row.deterministicRef.path, row.deterministicRef);
      if (row.priorRef) contactRefsByPath.set(row.priorRef.path, row.priorRef);
    });
    const contactRefs = [...contactRefsByPath.values()];
    const contactSnaps = await Promise.all(contactRefs.map((ref) => tx.get(ref)));
    const contactsByPath = new Map(contactSnaps.map((snap) => [snap.ref.path, snap]));
    rows.forEach((row) => {
      const prior = row.priorRef ? contactsByPath.get(row.priorRef.path) : null;
      const deterministic = contactsByPath.get(row.deterministicRef.path);
      row.existingContact = (prior?.exists ? prior : null) || (deterministic?.exists ? deterministic : null);
    });

    const pendingRows = rows.filter((row) => !row.existingContact);
    const identifierById = new Map();
    pendingRows.forEach((row) => row.identifiers.forEach((item) => identifierById.set(item.id, item)));
    const identifierRefs = [...identifierById.keys()].map((id) => db.collection("blockedIdentifiers").doc(id));
    const identifierSnaps = await Promise.all(identifierRefs.map((ref) => tx.get(ref)));
    const identifierSnapById = new Map(identifierSnaps.map((snap) => [snap.id, snap]));
    const now = admin.firestore.Timestamp.now();

    const results = rows.map((row) => {
      if (row.existingContact) {
        const existing = row.existingContact.data() || {};
        return {
          solicitudId: row.solicitudId,
          blockedContactId: row.existingContact.id,
          status: existing.active === false ? "previously_revoked" : "already_blocked",
        };
      }

      const contactId = "report_" + row.solicitudId;
      const relatedIdentifiers = row.identifiers;
      tx.create(row.deterministicRef, {
        nombre: row.payload.nombreCompleto || null,
        email: row.payload.email || null,
        telefono: row.payload.telefono || null,
        cuil: row.payload.cuil || null,
        reason,
        origin: "manual",
        source: "report",
        active: true,
        identifierIds: relatedIdentifiers.map((item) => item.id),
        solicitudId: row.solicitudId,
        eventAt: now,
        createdAt: now,
        updatedAt: now,
        createdBy: context.auth.uid,
      });
      relatedIdentifiers.forEach((item) => {
        const ref = db.collection("blockedIdentifiers").doc(item.id);
        const existing = identifierSnapById.get(item.id);
        tx.set(ref, {
          type: item.type,
          hash: item.hash,
          value: item.value || null,
          maskedValue: item.value ? mask(item.type, item.value) : null,
          active: true,
          contactIds: admin.firestore.FieldValue.arrayUnion(contactId),
          createdAt: existing?.exists ? existing.data()?.createdAt || now : now,
          updatedAt: now,
        }, { merge: true });
      });
      tx.set(row.solicitudRef, {
        blockedAt: now,
        blockedContactId: contactId,
        blockReason: reason,
      }, { merge: true });
      tx.create(db.collection("antifraudEvents").doc(), {
        rule: reason,
        reason,
        origin: "manual",
        source: "report",
        blockedContactId: contactId,
        solicitudId: row.solicitudId,
        identifierHashes: relatedIdentifiers.map(({ type, hash }) => ({ type, hash })),
        createdAt: now,
        createdBy: context.auth.uid,
      });
      return { solicitudId: row.solicitudId, blockedContactId: contactId, status: "blocked" };
    });
    return { results };
  });
};

const listBlockedContacts = async (context) => {
  await assertAdmin(context);
  const snapshot = await db.collection("blockedContacts").orderBy("updatedAt", "desc").limit(500).get();
  return snapshot.docs.map((item) => {
    const data = item.data();
    return {
      id: item.id,
      nombre: data.nombre || null,
      email: data.email || null,
      telefono: data.telefono || null,
      cuil: data.cuil || null,
      reason: data.reason || null,
      origin: data.origin || null,
      source: data.source || null,
      active: data.active !== false,
      eventAt: (data.eventAt || data.createdAt || data.updatedAt)?.toMillis?.() || null,
      updatedAt: data.updatedAt?.toMillis?.() || null,
      revokedAt: data.revokedAt?.toMillis?.() || null,
    };
  });
};
module.exports = {
  submitSolicitud,
  manageBlockedContact,
  blockSolicitudesFromReport,
  listBlockedContacts,
  normalize,
  normalizePayload,
  identifiersFor,
};
