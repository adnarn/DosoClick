import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { z } from "zod";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate } from "../middleware/auth.js";
import { createSensitiveAccessLimiter } from "../middleware/rateLimit.js";
import {
  isNimcService,
  isServiceEnabled,
} from "../config/catalogue.js";
import {
  badRequest,
  forbidden,
  notFound,
} from "../utils/errors.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";
import {
  checkBulkJobStatus,
  copySuccessfulBulkJobs,
  copySuccessfulFullBulkJob,
  copySuccessfulFullBulkJobs,
  ensureSlipAccess,
  exportSuccessfulFullCsv,
  findOwnedBulkJob,
  getBulkJobStats,
  getBulkService,
  getSlipFeeForService,
  listBulkJobs,
  resolveSlipFilePath,
  revealBulkJobResult,
  serializeBulkJob,
  submitBulkJobs,
  verifyBulkSlipSignature,
} from "../services/bulkJobs.js";
import { runInTransaction } from "../db/mongo.js";

const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

const submitSchema = z
  .object({
    serviceId: z.string().trim().min(1).max(100),
    trackingIds: z.union([z.string(), z.array(z.string())]).optional(),
    trackingIdsText: z.string().optional(),
    inputs: z.union([z.string(), z.array(z.string())]).optional(),
    inputsText: z.string().optional(),
    ids: z.union([z.string(), z.array(z.string())]).optional(),
    nins: z.union([z.string(), z.array(z.string())]).optional(),
  })
  .strict();

const checkStatusSchema = z
  .object({
    serviceId: z.string().trim().min(1).max(100).optional(),
    trackingId: z.string().trim().min(1).max(200).optional(),
    input: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.trackingId || value.input), {
    message: "Enter a tracking ID.",
  });

const checkQuerySchema = z
  .object({
    serviceId: z.string().trim().min(1).max(100).optional(),
    trackingId: z.string().trim().min(1).max(200).optional(),
    input: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.trackingId || value.input), {
    message: "Enter a tracking ID.",
  });

const copySuccessfulSchema = z
  .object({
    serviceId: z.string().trim().min(1).max(100),
  })
  .strict();

const listQuerySchema = z
  .object({
    serviceId: z.string().trim().min(1).max(100).optional(),
    service: z.string().trim().min(1).max(100).optional(),
    status: z
      .enum(["pending", "processing", "completed", "failed", "rejected", "refunded"])
      .optional(),
    search: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    sort: z.enum(["createdAt", "updatedAt", "status", "amount"]).default("createdAt"),
    order: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

const statsQuerySchema = z
  .object({
    serviceId: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

const findServiceForRequest = (catalogue, serviceId) => {
  const entry = getBulkService(catalogue, serviceId);
  if (entry) return entry;
  const service =
    typeof catalogue?.getServiceById === "function"
      ? catalogue.getServiceById(serviceId)
      : (catalogue?.services || []).find((item) => item.id === serviceId) ||
        null;
  if (!service) {
    throw notFound("SERVICE_NOT_FOUND", "Service not found.");
  }
  throw badRequest(
    "SERVICE_NOT_BULK_ENABLED",
    "This service does not support bulk tracking-ID requests.",
  );
};

export const createBulkJobsRouter = (deps) => {
  const { db, client, config, logger, catalogue, emailAdapter } = deps;
  const authenticate = createAuthenticate({ db, config });
  const router = Router();
  const ownerCopySuccessfulLimiter = createSensitiveAccessLimiter(config, {
    scope: "owner-copy-successful",
  });
  const ownerFullCopyLimiter = createSensitiveAccessLimiter(config, {
    scope: "owner-copy-successful-full",
  });
  const ownerFullExportLimiter = createSensitiveAccessLimiter(config, {
    scope: "owner-export-successful-full",
  });
  const ownerRevealLimiter = createSensitiveAccessLimiter(config, {
    scope: "owner-result-reveal",
  });
  const assertBulkServiceAvailable = (service) => {
    if (
      isNimcService(service) &&
      !isServiceEnabled(service, config.enabledNimcServices)
    ) {
      throw forbidden(
        "NIMC_LICENCE_REQUIRED",
        "Requires NIMC licence. This NIMC service is not enabled on this server.",
      );
    }
  };

  // ---- Public signed slip file download ----
  // The job owner first requests a short-lived signed URL via an authenticated
  // endpoint (which also handles the one-time slip fee). The URL itself is
  // bearer-only for the slip file and expires after 15 minutes.
  router.get(
    "/:id/slip-file",
    asyncHandler(async (req, res) => {
      const jobId = toObjectId(req.params.id);
      if (!jobId) {
        throw badRequest("INVALID_JOB_ID", "Invalid job ID.");
      }
      const job = await db.collection("service_requests").findOne({
        _id: jobId,
        requestType: "bulk_job",
      });
      if (!job) {
        throw notFound("JOB_NOT_FOUND", "Bulk job not found.");
      }
      const signatureError = verifyBulkSlipSignature({
        job,
        expiry: req.query.exp,
        signature: req.query.sig,
        config,
      });
      if (signatureError === "EXPIRED_SIGNATURE") {
        throw badRequest("EXPIRED_SIGNATURE", "Download link has expired.");
      }
      if (signatureError) {
        throw badRequest("INVALID_SIGNATURE", "Invalid download signature.");
      }
      if (job.status !== "completed" || !job.fileReference) {
        throw notFound("SLIP_NOT_FOUND", "Slip not found.");
      }
      const filePath = resolveSlipFilePath(job.fileReference);
      if (!filePath || !fs.existsSync(filePath)) {
        throw notFound("FILE_NOT_FOUND", "Slip file not found.");
      }
      const filename = path.basename(filePath);
      res.download(filePath, filename);
    }),
  );

  router.use(authenticate);

  router.get(
    "/stats",
    asyncHandler(async (req, res) => {
      const parsed = statsQuerySchema.safeParse({
        serviceId: req.query.serviceId,
      });
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid query parameters.");
      }
      const userId = toObjectId(req.user.id);
      if (!userId) {
        throw badRequest("INVALID_USER", "Invalid authenticated user.");
      }
      const stats = await getBulkJobStats({
        db,
        userId,
        serviceId: parsed.data.serviceId,
      });
      res.status(200).json({ success: true, stats });
    }),
  );

  router.post(
    "/check-status",
    asyncHandler(async (req, res) => {
      const parsed = checkStatusSchema.safeParse(req.body || {});
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Enter a tracking ID.");
      }
      const userId = toObjectId(req.user.id);
      if (!userId) {
        throw badRequest("INVALID_USER", "Invalid authenticated user.");
      }
      const { serviceId } = parsed.data;
      const trackingId = parsed.data.trackingId || parsed.data.input;
      let slipFee = 0;
      let bulkConfig = null;
      if (serviceId) {
        const entry = getBulkService(catalogue, serviceId);
        if (entry) {
          slipFee = await getSlipFeeForService(db, entry.service);
          bulkConfig = entry.config;
        }
      }
      const job = await checkBulkJobStatus({
        db,
        config,
        userId,
        serviceId,
        trackingId,
        bulkConfig,
        slipFee,
      });
      res.status(200).json({ success: true, job });
    }),
  );

  // Also accept GET for simple status checks, e.g. from a shareable link.
  router.get(
    "/check-status",
    asyncHandler(async (req, res) => {
      const parsed = checkQuerySchema.safeParse({
        serviceId: req.query.serviceId,
        trackingId: req.query.trackingId,
        input: req.query.input,
      });
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Enter a tracking ID.");
      }
      const userId = toObjectId(req.user.id);
      if (!userId) {
        throw badRequest("INVALID_USER", "Invalid authenticated user.");
      }
      const { serviceId } = parsed.data;
      const trackingId = parsed.data.trackingId || parsed.data.input;
      let slipFee = 0;
      let bulkConfig = null;
      if (serviceId) {
        const entry = getBulkService(catalogue, serviceId);
        if (entry) {
          slipFee = await getSlipFeeForService(db, entry.service);
          bulkConfig = entry.config;
        }
      }
      const job = await checkBulkJobStatus({
        db,
        config,
        userId,
        serviceId,
        trackingId,
        bulkConfig,
        slipFee,
      });
      res.status(200).json({ success: true, job });
    }),
  );

  router.post(
    "/copy-successful",
    ownerCopySuccessfulLimiter,
    asyncHandler(async (req, res) => {
      const parsed = copySuccessfulSchema.safeParse(req.body || {});
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid copy request payload.");
      }
      const userId = toObjectId(req.user.id);
      if (!userId) {
        throw badRequest("INVALID_USER", "Invalid authenticated user.");
      }
      const { serviceId } = parsed.data;
      const { service, config: bulkConfig } = findServiceForRequest(
        catalogue,
        serviceId,
      );
      if (
        isNimcService(service) &&
        !isServiceEnabled(service, config.enabledNimcServices)
      ) {
        throw forbidden(
          "NIMC_LICENCE_REQUIRED",
          "Requires NIMC licence. This NIMC service is not enabled on this server.",
        );
      }
      const result = await copySuccessfulBulkJobs({
        db,
        userId,
        serviceId,
        bulkConfig,
      });
      res.status(200).json({ success: true, ...result });
    }),
  );

  router.post(
    "/copy-successful-full",
    ownerFullCopyLimiter,
    asyncHandler(async (req, res) => {
      const parsed = copySuccessfulSchema.safeParse(req.body || {});
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid copy request payload.");
      }
      const userId = toObjectId(req.user.id);
      if (!userId) {
        throw badRequest("INVALID_USER", "Invalid authenticated user.");
      }
      const { serviceId } = parsed.data;
      const { service, config: bulkConfig } = findServiceForRequest(
        catalogue,
        serviceId,
      );
      assertBulkServiceAvailable(service);
      const result = await copySuccessfulFullBulkJobs({
        db,
        actor: req.user,
        serviceId,
        config,
        bulkConfig,
      });
      res.status(200).json({ success: true, ...result });
    }),
  );

  const handleFullSuccessfulExport = async (req, res) => {
    const rawServiceId =
      req.method === "GET"
        ? req.query.serviceId || req.query.service
        : req.body?.serviceId;
    const parsed = copySuccessfulSchema.safeParse({
      serviceId: rawServiceId,
    });
    if (!parsed.success) {
      throw badRequest("VALIDATION_ERROR", "Invalid export request payload.");
    }
    const userId = toObjectId(req.user.id);
    if (!userId) {
      throw badRequest("INVALID_USER", "Invalid authenticated user.");
    }
    const { serviceId } = parsed.data;
    const { service, config: bulkConfig } = findServiceForRequest(
      catalogue,
      serviceId,
    );
    assertBulkServiceAvailable(service);
    const result = await exportSuccessfulFullCsv({
      db,
      actor: req.user,
      serviceId,
      config,
      bulkConfig,
    });
    res.status(200).json({ success: true, ...result });
  };

  router.post(
    "/export-successful-full",
    ownerFullExportLimiter,
    asyncHandler(handleFullSuccessfulExport),
  );
  router.get(
    "/export-successful-full",
    ownerFullExportLimiter,
    asyncHandler(handleFullSuccessfulExport),
  );

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const idempotencyKey = (req.get("Idempotency-Key") || "").trim();
      if (!idempotencyKey) {
        throw badRequest(
          "IDEMPOTENCY_KEY_REQUIRED",
          "Idempotency-Key header is required for bulk submissions.",
        );
      }
      if (!IDEMPOTENCY_PATTERN.test(idempotencyKey)) {
        throw badRequest(
          "INVALID_IDEMPOTENCY_KEY",
          "Idempotency-Key must be 1-128 characters using letters, numbers, ., _, : or -.",
        );
      }

      const parsed = submitSchema.safeParse(req.body || {});
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid bulk request payload.");
      }
      const {
        serviceId,
        trackingIds,
        trackingIdsText,
        inputs,
        inputsText,
        ids,
        nins,
      } = parsed.data;
      const trackingIdsInput =
        trackingIds !== undefined
          ? trackingIds
          : trackingIdsText !== undefined
            ? trackingIdsText
            : inputs !== undefined
              ? inputs
              : inputsText !== undefined
                ? inputsText
                : ids !== undefined
                  ? ids
                  : nins ?? "";
      const { service } = findServiceForRequest(catalogue, serviceId);

      const nimc = isNimcService(service);
      if (nimc && !isServiceEnabled(service, config.enabledNimcServices)) {
        logger.warn("Blocked NIMC bulk request: service not enabled", {
          userId: req.user.id,
          serviceId: service.id,
        });
        throw forbidden(
          "NIMC_LICENCE_REQUIRED",
          "Requires NIMC licence. This NIMC service is not enabled on this server.",
        );
      }
      if (!service.enabled) {
        throw forbidden(
          "SERVICE_DISABLED",
          "This service is currently disabled.",
        );
      }
      if (!(service.requiredRoles || []).includes(req.user.role)) {
        throw forbidden(
          "FORBIDDEN",
          "You do not have permission to use this service.",
        );
      }
      if (!service.requestable) {
        throw badRequest(
          "SERVICE_NOT_REQUESTABLE",
          "This service does not accept direct requests.",
        );
      }

      const { config: bulkConfig } = getBulkService(catalogue, service.id);
      const result = await submitBulkJobs({
        db,
        client,
        config,
        logger,
        user: req.user,
        service,
        bulkConfig,
        trackingIdsInput,
        idempotencyKey,
      });

      res.status(result.replay ? 200 : 201).json(result.response);
    }),
  );

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const parsed = listQuerySchema.safeParse({
        serviceId: req.query.serviceId,
        service: req.query.service,
        status: req.query.status,
        search: req.query.search,
        page: req.query.page,
        limit: req.query.limit,
        sort: req.query.sort,
        order: req.query.order,
      });
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid query parameters.");
      }
      const userId = toObjectId(req.user.id);
      if (!userId) {
        throw badRequest("INVALID_USER", "Invalid authenticated user.");
      }
      const { serviceId, service, status, search, page, limit, sort, order } =
        parsed.data;
      const resolvedServiceId = serviceId || service;
      let slipFee = 0;
      if (resolvedServiceId) {
        const entry = getBulkService(catalogue, resolvedServiceId);
        if (entry) slipFee = await getSlipFeeForService(db, entry.service);
      }
      const result = await listBulkJobs({
        db,
        config,
        userId,
        serviceId: resolvedServiceId,
        status,
        search,
        page,
        limit,
        sort,
        order,
        slipFee,
      });
      res.status(200).json({ success: true, ...result });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const job = await findOwnedBulkJob({
        db,
        userId: req.user.id,
        jobId: req.params.id,
      });
      const entry = getBulkService(catalogue, job.serviceId);
      const slipFee = entry
        ? await getSlipFeeForService(db, entry.service)
        : Number(job.slipFee) || 0;
      res.status(200).json({
        success: true,
        job: serializeBulkJob(job, { slipFee }),
      });
    }),
  );

  const handleOwnerReveal = async (req, res) => {
    const job = await findOwnedBulkJob({
      db,
      userId: req.user.id,
      jobId: req.params.id,
    });
    const entry = getBulkService(catalogue, job.serviceId);
    const result = await revealBulkJobResult({
      db,
      actor: req.user,
      job,
      config,
      bulkConfig: entry?.config,
    });
    res.status(200).json({ success: true, ...result });
  };
  router.post(
    "/:id/reveal",
    ownerRevealLimiter,
    asyncHandler(handleOwnerReveal),
  );
  router.post(
    "/:id/reveal-result",
    ownerRevealLimiter,
    asyncHandler(handleOwnerReveal),
  );

  router.post(
    "/:id/copy-successful-full",
    ownerFullCopyLimiter,
    asyncHandler(async (req, res) => {
      const job = await findOwnedBulkJob({
        db,
        userId: req.user.id,
        jobId: req.params.id,
      });
      const entry = getBulkService(catalogue, job.serviceId);
      const result = await copySuccessfulFullBulkJob({
        db,
        actor: req.user,
        job,
        config,
        bulkConfig: entry?.config,
      });
      res.status(200).json({ success: true, ...result });
    }),
  );

  const handleSlipAccess = async (req, res) => {
    const access = await ensureSlipAccess({
      db,
      client,
      config,
      logger,
      catalogue,
      user: req.user,
      jobId: req.params.id,
    });
    const entry = getBulkService(catalogue, access.job.serviceId);
    const slipFee = entry
      ? await getSlipFeeForService(db, entry.service)
      : Number(access.job.slipFee) || 0;
    res.status(200).json({
      success: true,
      downloadUrl: access.downloadUrl,
      fee: access.fee,
      feeChargedNow: access.feeChargedNow,
      alreadyCharged: access.alreadyCharged,
      ...(access.balance !== undefined ? { balance: access.balance } : {}),
      job: serializeBulkJob(access.job, { slipFee }),
    });
  };

  router.post(
    "/:id/slip-access",
    asyncHandler(handleSlipAccess),
  );
  router.post("/:id/download-slip", asyncHandler(handleSlipAccess));

  // Download the slip directly for an authenticated owner. This also charges
  // the one-time slip fee (if any) before sending the file.
  const handleOwnerSlipDownload = async (req, res) => {
    const access = await ensureSlipAccess({
      db,
      client,
      config,
      logger,
      catalogue,
      user: req.user,
      jobId: req.params.id,
    });
    if (!access.filePath || !fs.existsSync(access.filePath)) {
      throw notFound("FILE_NOT_FOUND", "Slip file not found.");
    }
    const filename = path.basename(access.filePath);
    res.download(access.filePath, filename);
  };
  router.post("/:id/slip", asyncHandler(handleOwnerSlipDownload));
  router.get("/:id/slip", asyncHandler(handleOwnerSlipDownload));

  return router;
};
