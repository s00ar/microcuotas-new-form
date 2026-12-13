"use strict";

const { loadClientifyConfig, publicError, syncSolicitudWithClientify } = require("../services/clientify");

const createClientifySyncHandler = ({
  fieldValue,
  configLoader = loadClientifyConfig,
  sync = syncSolicitudWithClientify,
  logger = console,
} = {}) => {
  if (!fieldValue || typeof fieldValue.serverTimestamp !== "function") {
    throw new Error("Firestore FieldValue is required");
  }

  return async (snapshot, context = {}) => {
    const solicitudId = context.params?.solicitudId || snapshot.id;
    const docRef = snapshot.ref;
    // QA uses a reserved email domain. Do not trust a caller-supplied marker alone.
    const isFixture = (data) => /@example\.invalid$/i.test(String(data?.email || "").trim());
    if (isFixture(snapshot.data())) return null;

    // Never fall back to stale event data if the refresh fails or the row was removed.
    const latestSnapshot = await docRef.get();
    if (!latestSnapshot.exists) return null;
    const latestData = latestSnapshot.data();
    if (!latestData || isFixture(latestData)) return null;

    if (latestData.clientify?.status === "success" && latestData.clientify?.contactId) {
      logger.info("Clientify sync already completed", {
        solicitudId,
        contactId: latestData.clientify.contactId,
      });
      return null;
    }

    // Field paths preserve other sync metadata. update() cannot recreate a deleted document.
    const writeStatus = (fields) =>
      docRef.update(
        Object.fromEntries(Object.entries(fields).map(([key, value]) => ["clientify." + key, value])),
      );
    const previousAttempts = Number.isFinite(latestData.clientify?.attempts)
      ? latestData.clientify.attempts
      : 0;
    let config;

    try {
      config = configLoader();
    } catch (error) {
      await writeStatus({
        status: "error",
        contactId: latestData.clientify?.contactId || null,
        attempts: previousAttempts,
        lastAttemptAt: latestData.clientify?.lastAttemptAt || null,
        syncedAt: null,
        lastError: publicError(error),
      });
      logger.error("Clientify sync configuration failed", {
        solicitudId,
        code: error?.code || "clientify_invalid_config",
      });
      return null;
    }

    if (!config.enabled) {
      await writeStatus({
        status: "disabled",
        contactId: latestData.clientify?.contactId || null,
        attempts: previousAttempts,
        lastAttemptAt: latestData.clientify?.lastAttemptAt || null,
        syncedAt: latestData.clientify?.syncedAt || null,
        lastError: null,
      });
      logger.info("Clientify sync disabled", { solicitudId });
      return null;
    }

    await writeStatus({
      status: "pending",
      contactId: latestData.clientify?.contactId || null,
      attempts: previousAttempts,
      lastAttemptAt: latestData.clientify?.lastAttemptAt || null,
      syncedAt: null,
      lastError: null,
    });

    try {
      const result = await sync({
        solicitudId,
        solicitud: latestData,
        config,
        logger,
        onAttempt: async (attempt) => {
          await writeStatus({
            status: "pending",
            contactId: latestData.clientify?.contactId || null,
            attempts: previousAttempts + attempt,
            lastAttemptAt: fieldValue.serverTimestamp(),
            syncedAt: null,
            lastError: null,
          });
        },
      });

      await writeStatus({
        status: "success",
        contactId: result.contactId,
        attempts: previousAttempts + result.attempts,
        lastAttemptAt: fieldValue.serverTimestamp(),
        syncedAt: fieldValue.serverTimestamp(),
        lastError: null,
        action: result.action,
      });
    } catch (error) {
      const attempts = previousAttempts + (error?.attempts || 0);
      await writeStatus({
        status: error?.conflict ? "conflict" : "error",
        contactId: latestData.clientify?.contactId || null,
        attempts,
        lastAttemptAt: attempts > previousAttempts ? fieldValue.serverTimestamp() : null,
        syncedAt: null,
        lastError: publicError(error),
      });
      logger.error("Clientify synchronization recorded as failed", {
        solicitudId,
        status: error?.status ?? null,
        code: error?.code || "clientify_error",
        attempts,
      });
    }

    return null;
  };
};

module.exports = { createClientifySyncHandler };
