import "./config/loadEnv.js";

import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { connectMongo } from "./db/mongo.js";
import {
  backfillServiceRequestReferences,
  redactExpiredSensitiveInputs,
} from "./services/serviceRequests.js";
import { ensureDefaultFormsSeeded } from "./services/forms.js";
import { deleteExpiredFormUploads } from "./services/formUploads.js";
import { createLogger } from "./utils/logger.js";

const start = async () => {
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.logLevel });

  const { client, db } = await connectMongo({
    uri: config.mongoUri,
    dbName: config.mongoDbName,
  });

  const seededForms = await ensureDefaultFormsSeeded(db);
  if (seededForms > 0) {
    logger.info("Seeded default programme forms", { count: seededForms });
  }

  const backfilledReferences = await backfillServiceRequestReferences(db);
  if (backfilledReferences > 0) {
    logger.info("Backfilled service request references", {
      count: backfilledReferences,
    });
  }

  const runSensitiveInputRedaction = async () => {
    try {
      const redacted = await redactExpiredSensitiveInputs(db, {
        retentionDays: config.sensitiveInputRetentionDays,
        pinRetentionDays: config.pinRetentionDays,
      });
      const deletedUploads = await deleteExpiredFormUploads(db, {
        uploadRetentionDays: config.uploadRetentionDays,
        sensitiveRetentionDays: config.sensitiveInputRetentionDays,
      });
      if (redacted > 0 || deletedUploads > 0) {
        logger.info("Applied sensitive data retention", {
          redacted,
          deletedUploads,
          retentionDays: config.sensitiveInputRetentionDays,
          uploadRetentionDays: config.uploadRetentionDays,
          pinRetentionDays: config.pinRetentionDays,
        });
      }
    } catch (error) {
      logger.error("Sensitive input redaction failed", { error });
    }
  };

  await runSensitiveInputRedaction();
  const redactionTimer = setInterval(
    runSensitiveInputRedaction,
    60 * 60 * 1000,
  );
  redactionTimer.unref?.();

  const app = createApp({ db, client, config, logger });

  const server = app.listen(config.port, config.host, () => {
    logger.info("DosaClick server listening", {
      host: config.host,
      port: config.port,
    });
  });

  server.on("error", (error) => {
    logger.error("HTTP server error", { error });
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info("Shutting down server", { signal });
    clearInterval(redactionTimer);

    const forceExit = setTimeout(() => {
      logger.warn("Forcing shutdown after timeout");
      server.closeAllConnections?.();
      process.exit(1);
    }, 10_000);
    forceExit.unref?.();

    server.close(async () => {
      clearTimeout(forceExit);
      try {
        await client.close();
      } catch (error) {
        logger.warn("Error closing MongoDB client", { error });
      } finally {
        process.exit(0);
      }
    });
    server.closeIdleConnections?.();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
};

start().catch((error) => {
  // Avoid printing raw startup errors or configuration values. Configuration
  // validation messages only contain variable names and validation rules.
  const message = String(error?.message || "");
  const safeMessage = message.startsWith("Invalid environment configuration")
    ? message
    : null;
  process.stderr.write(
    `${JSON.stringify({
      level: "error",
      message: "Failed to start server",
      name: error?.name || "Error",
      code: error?.code || null,
      ...(safeMessage ? { reason: safeMessage } : {}),
    })}\n`,
  );
  process.exit(1);
});
