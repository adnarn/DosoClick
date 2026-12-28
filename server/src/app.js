import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";

import { defaultCatalogue } from "./config/catalogue.js";
import { createErrorHandler } from "./middleware/errorHandler.js";
import { createApiLimiter, createAuthLimiter } from "./middleware/rateLimit.js";
import { createRequestLogger } from "./middleware/requestLogger.js";
import { createAuditRouter } from "./routes/audit.js";
import { createAuthRouter } from "./routes/auth.js";
import { createServicesRouter } from "./routes/services.js";
import { createFormsRouter } from "./routes/forms.js";
import { createWalletRouter } from "./routes/wallet.js";
import { createWebhooksRouter } from "./routes/webhooks.js";
import { createAdminRouter } from "./routes/admin.js";
import { createAdminFormsRouter } from "./routes/adminForms.js";
import { createStaffRouter } from "./routes/staff.js";
import { createRequestsRouter } from "./routes/requests.js";
import { createNotificationsRouter } from "./routes/notifications.js";
import { createBulkJobsRouter } from "./routes/bulkJobs.js";
import { createLogger } from "./utils/logger.js";
import { notFound } from "./utils/errors.js";
import { MonnifyClient } from "./services/monnify.js";
import { createEmailAdapter } from "./email/adapter.js";

const createCorsMiddleware = (origins) => (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && origins.length > 0) {
    const allowed =
      origins.includes("*") ||
      origins.includes(origin);
    if (allowed) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization, Idempotency-Key, X-Requested-With",
      );
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
      if (req.method === "OPTIONS") {
        return res.status(204).end();
      }
    }
  }
  return next();
};

export const createApp = ({
  db,
  client,
  config,
  logger = createLogger({ level: config.logLevel }),
  providerAdapter,
  catalogue = defaultCatalogue,
  monnifyClient,
  emailAdapter,
}) => {
  if (!db || !client) {
    throw new Error("createApp requires a connected MongoDB db and client.");
  }

  const app = express();
  app.disable("x-powered-by");
  if (config.trustProxy !== false && config.trustProxy !== undefined) {
    app.set("trust proxy", config.trustProxy);
  }

  const resolvedEmailAdapter =
    emailAdapter ||
    createEmailAdapter({
      provider: config.email?.provider || config.emailProvider || "console",
      apiKey: config.email?.apiKey ?? config.resendApiKey,
      from: config.email?.from ?? config.emailFrom,
    });

  const deps = {
    db,
    client,
    config,
    logger,
    providerAdapter,
    catalogue,
    emailAdapter: resolvedEmailAdapter,
    monnifyClient:
      monnifyClient || new MonnifyClient({ ...config.monnify, logger }),
  };

  app.use(helmet());
  app.use(cookieParser());
  app.use(createCorsMiddleware(config.corsOrigins || []));
  app.use(
    express.json({
      limit: "100kb",
      verify: (req, res, buf) => {
        req.rawBody = Buffer.from(buf);
      },
    }),
  );
  app.use(createRequestLogger({ logger }));

  app.get("/health", (req, res) => {
    res.status(200).json({ status: "ok" });
  });

  app.get("/", (req, res) => {
    res.status(200).json({
      success: true,
      service: "DosaClick API",
      status: "ok",
      health: "/health",
    });
  });

  app.use("/api", createApiLimiter(config));
  app.use("/api/auth", createAuthLimiter(config), createAuthRouter(deps));
  app.use("/api/wallet", createWalletRouter(deps));
  app.use("/api/services", createServicesRouter(deps));
  app.use("/api/forms", createFormsRouter(deps));
  app.use("/api/audit-logs", createAuditRouter(deps));
  app.use("/api/webhooks", createWebhooksRouter(deps));
  app.use("/api/admin/forms", createAdminFormsRouter(deps));
  app.use("/api/admin", createAdminRouter(deps));
  app.use("/api/staff", createStaffRouter(deps));
  app.use("/api/requests", createRequestsRouter(deps));
  app.use("/api/notifications", createNotificationsRouter(deps));
  app.use("/api/bulk-jobs", createBulkJobsRouter(deps));

  app.use((req, res, next) => {
    next(notFound("NOT_FOUND", "Route not found."));
  });

  app.use(createErrorHandler({ logger }));

  return app;
};
