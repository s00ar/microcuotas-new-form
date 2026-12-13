"use strict";

const {
  loadClientifyConfig,
  publicError,
  syncSolicitudWithClientify,
} = require("../services/clientify");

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
    let latestData = snapshot.data() || {};

    try {
      const latestSnapshot = await docRef.get();
      if (latestSnapshot.exists) {
        latestData = latestSnapshot.data() || latestData;
      }
    } catch (error) {
      logger.warn("Clientify sync could not refresh solicitud", {
        solicitudId,
        code: error?.code || null,
      });
    }

    if (latestData.clientify?.status === "success" && latestData.clientify?.contactId) {
      logger.info("Clientify sync already completed", {
        solicitudId,
        contactId: latestData.clientify.contactId,
      });
      return null;
    }

    const previousAttempts = Number.isFinite(latestData.clientify?.attempts)
      ? latestData.clientify.attempts
      : 0;
    let config;

    try {
      config = configLoader();
    } catch (error) {
      await docRef.set(
        {
          clientify: {
            status: "error",
            contactId: latestData.clientify?.contactId || null,
            attempts: previousAttempts,
            lastAttemptAt: latestData.clientify?.lastAttemptAt || null,
            syncedAt: null,
            lastError: publicError(error),
          },
        },
        { merge: true }
      );
      logger.error("Clientify sync configuration failed", {
        solicitudId,
        code: error?.code || "clientify_invalid_config",
      });
      return null;
    }

    if (!config.enabled) {
      await docRef.set(
        {
          clientify: {
            status: "disabled",
            contactId: latestData.clientify?.contactId || null,
            attempts: previousAttempts,
            lastAttemptAt: latestData.clientify?.lastAttemptAt || null,
            syncedAt: latestData.clientify?.syncedAt || null,
            lastError: null,
          },
        },
        { merge: true }
      );
      logger.info("Clientify sync disabled", { solicitudId });
      return null;
    }

    await docRef.set(
      {
        clientify: {
          status: "pending",
          contactId: latestData.clientify?.contactId || null,
          attempts: previousAttempts,
          lastAttemptAt: latestData.clientify?.lastAttemptAt || null,
          syncedAt: null,
          lastError: null,
        },
      },
      { merge: true }
    );

    try {
      const result = await sync({
        solicitudId,
        solicitud: latestData,
        config,
        logger,
        onAttempt: async (attempt) => {
          await docRef.set(
            {
              clientify: {
                status: "pending",
                contactId: latestData.clientify?.contactId || null,
                attempts: previousAttempts + attempt,
                lastAttemptAt: fieldValue.serverTimestamp(),
                syncedAt: null,
                lastError: null,
              },
            },
            { merge: true }
          );
        },
      });

      await docRef.set(
        {
          clientify: {
            status: "success",
            contactId: result.contactId,
            attempts: previousAttempts + result.attempts,
            lastAttemptAt: fieldValue.serverTimestamp(),
            syncedAt: fieldValue.serverTimestamp(),
            lastError: null,
            action: result.action,
          },
        },
        { merge: true }
      );
    } catch (error) {
      const attempts = previousAttempts + (error?.attempts || 0);
      await docRef.set(
        {
          clientify: {
            status: error?.conflict ? "conflict" : "error",
            contactId: latestData.clientify?.contactId || null,
            attempts,
            lastAttemptAt: attempts > previousAttempts ? fieldValue.serverTimestamp() : null,
            syncedAt: null,
            lastError: publicError(error),
          },
        },
        { merge: true }
      );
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
