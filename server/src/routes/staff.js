import { Router } from "express";
import { z } from "zod";
import { ObjectId } from "mongodb";
import { randomUUID } from "node:crypto";
import multer from "multer";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate, requireRole } from "../middleware/auth.js";
import { createSensitiveAccessLimiter } from "../middleware/rateLimit.js";
import { validateBody } from "../middleware/validate.js";
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  unprocessable,
} from "../utils/errors.js";
import { logAudit } from "../services/audit.js";
import { createEmailAdapter } from "../email/adapter.js";
import { sendEmailSafely } from "../email/send.js";
import {
  buildRequestCompletedEmail,
  buildRequestFailedEmail,
} from "../email/templates.js";
import { createRequestNotification } from "../services/notifications.js";
import { getServiceRequestReference } from "../services/serviceRequests.js";
import { getStockServiceConfig } from "../services/pinStock.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";
import {
  decryptServiceInputs,
  displayServiceInputs,
  encryptValue,
  maskIdentifier,
} from "../utils/encryption.js";
import { hashSensitiveValue } from "../utils/hash.js";
import {
  BULK_SENSITIVE_RESULT_KEYS,
  bulkJobTrackingIdField,
  getBulkJobInputField,
  getBulkServiceConfig,
  logBulkJobInputAccess,
  revealBulkJobInputValue,
  serializeBulkJob,
} from "../services/bulkJobs.js";
import {
  validateDownloadExpiry,
  verifyDownloadSignature,
} from "../utils/downloadSignature.js";
import { normalizeFormFields } from "../services/forms.js";
import {
  serializeFormUploads,
  UPLOAD_ROOT,
} from "../services/formUploads.js";
import path from "path";
import fs from "fs";

const uploadDir = UPLOAD_ROOT;
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const MAX_COMPLETION_UPLOAD_BYTES = 10 * 1024 * 1024;
const COMPLETION_UPLOAD_TYPES = {
  ".pdf": ["application/pdf"],
  ".jpg": ["image/jpeg", "image/pjpeg"],
  ".png": ["image/png"],
};

const completionUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_COMPLETION_UPLOAD_BYTES },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const allowedMimeTypes = COMPLETION_UPLOAD_TYPES[extension];
    if (!allowedMimeTypes?.includes(file.mimetype)) {
      callback(
        badRequest(
          "INVALID_UPLOAD_TYPE",
          "Only PDF, JPG, and PNG files are allowed.",
        ),
      );
      return;
    }
    callback(null, true);
  },
});

const parseCompletionMultipart = (req, res, next) => {
  if (typeof req.body?.result === "string") {
    try {
      req.body.result = JSON.parse(req.body.result);
    } catch {
      return next(
        badRequest("INVALID_COMPLETION_RESULT", "The completion result is invalid."),
      );
    }
  }
  next();
};

const receiveCompletionUpload = (req, res, next) => {
  completionUpload.single("file")(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return next(
          badRequest(
            "FILE_TOO_LARGE",
            "Completion attachments must be 10 MB or smaller.",
          ),
        );
      }
      return next(
        badRequest("INVALID_UPLOAD", "The completion attachment is invalid."),
      );
    }
    return next(error);
  });
};

const hasValidFileSignature = (file) => {
  if (!file?.buffer) return false;
  const extension = path.extname(file.originalname).toLowerCase();
  if (extension === ".pdf") {
    return file.buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (extension === ".jpg") {
    return (
      file.buffer[0] === 0xff &&
      file.buffer[1] === 0xd8 &&
      file.buffer[2] === 0xff
    );
  }
  if (extension === ".png") {
    return file.buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
  }
  return false;
};

const resolveUploadPath = (filename) => {
  if (
    typeof filename !== "string" ||
    !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\.(?:pdf|jpg|png)$/i.test(
      filename,
    )
  ) {
    return null;
  }

  const resolvedPath = path.resolve(uploadDir, filename);
  const relativePath = path.relative(uploadDir, resolvedPath);
  if (
    !relativePath ||
    relativePath.startsWith(`..${path.sep}`) ||
    relativePath === ".." ||
    path.isAbsolute(relativePath)
  ) {
    return null;
  }
  return resolvedPath;
};

const checkDownloadSignature =
  (secret) => (req, res, next) => {
    const { sig, exp } = req.query;
    const filePath = resolveUploadPath(req.params.filename);
    if (!filePath) {
      return next(
        badRequest("INVALID_FILENAME", "Invalid download filename."),
      );
    }

    const expiryError = validateDownloadExpiry(exp);
    if (expiryError) {
      const message =
        expiryError === "EXPIRED_SIGNATURE"
          ? "Download link has expired."
          : "Invalid download signature.";
      return next(badRequest(expiryError, message));
    }

    if (
      !verifyDownloadSignature({
        signature: sig,
        filename: req.params.filename,
        userId: req.user.id,
        expiry: exp,
        secret,
      })
    ) {
      return next(
        badRequest("INVALID_SIGNATURE", "Invalid download signature."),
      );
    }

    req.downloadPath = filePath;
    next();
  };

const standardCompletionResultSchema = z
  .object({
    title: z.string().min(1, "Result title is required.").max(200),
    message: z.string().optional(),
    details: z.record(z.string()).optional(),
  })
  .strict();

const pinCompletionResultSchema = z
  .object({
    serial: z.string().trim().max(200).optional(),
    pin: z.string().trim().min(1, "PIN is required.").max(500),
  })
  .strict();

const completeSchema = z
  .object({
    result: z
      .union([standardCompletionResultSchema, pinCompletionResultSchema])
      .optional(),
    name: z.string().trim().max(120).optional(),
    nin: z.string().trim().max(20).optional(),
    dateOfBirth: z.string().trim().max(20).optional(),
    oldTrackingId: z.string().trim().max(80).optional(),
    fileReference: z
      .string()
      .regex(
        /^\/api\/downloads\/[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\.(?:pdf|jpg|png)$/i,
      )
      .optional(),
    file: z.any().optional(), // Multer file object
  })
  .strict();

const claimSchema = z.object({}).strict();

const rejectSchema = z
  .object({
    reason: z.string().trim().min(1, "Reason is required.").max(500),
  })
  .strict();

const reassignSchema = z
  .object({
    staffId: z.string().min(1, "Staff ID is required."),
  })
  .strict();

const listQueueSchema = z
  .object({
    service: z.string().trim().min(1).max(100).optional(),
    status: z.enum(["pending", "processing", "completed", "rejected"]).optional(),
    minAgeHours: z.coerce.number().int().min(0).max(8760).optional(),
    search: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const QUEUE_STATUSES = ["pending", "processing", "completed", "rejected"];
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const serializeResult = (doc) =>
  doc.resultType === "pin"
    ? doc.status === "completed"
      ? { type: "pin", title: "PIN ready" }
      : null
    : doc.result || null;

const maskedBulkResult = (result) => {
  if (!result || typeof result !== "object") return null;
  const out = {};
  if (result.title) out.title = result.title;
  if (result.message) out.message = result.message;
  if (Array.isArray(result.details)) out.details = result.details;
  for (const key of BULK_SENSITIVE_RESULT_KEYS) {
    const value = result[key];
    if (value === undefined || value === null || value === "") continue;
    out[key] = value?.masked || maskIdentifier(String(value));
  }
  return out;
};

const buildQueueFilter = ({
  role,
  userId,
  service,
  status,
  minAgeHours,
  search,
  searchHash,
  now = Date.now(),
}) => {
  const clauses = [];

  if (status) {
    clauses.push({ status });
    if (role === "staff" && status !== "pending") {
      clauses.push({ claimedBy: userId });
    }
  } else if (role === "staff") {
    clauses.push({ $or: [{ status: "pending" }, { claimedBy: userId }] });
  }

  if (service) clauses.push({ serviceId: service });
  if (minAgeHours !== undefined) {
    clauses.push({
      createdAt: {
        $lte: new Date(now - minAgeHours * 60 * 60 * 1000),
      },
    });
  }
  if (search) {
    const referencePattern = new RegExp(escapeRegex(search), "i");
    clauses.push({
      $or: [
        { reference: referencePattern },
        { providerReference: referencePattern },
        { refundReference: referencePattern },
        ...(searchHash
          ? [{ inputHash: searchHash }, { trackingIdHash: searchHash }]
          : []),
      ],
    });
  }

  if (clauses.length === 0) return {};
  return clauses.length === 1 ? clauses[0] : { $and: clauses };
};

const serializeServiceRequest = (doc) => {
  const isBulkJob = doc.requestType === "bulk_job";
  const bulkSummary = isBulkJob ? serializeBulkJob(doc) : null;
  return {
    id: toObjectIdString(doc._id),
    serviceId: doc.serviceId,
    resultType: doc.resultType || null,
    serviceName: doc.serviceName,
    category: doc.category || null,
    amount: doc.amount,
    currency: doc.currency || "NGN",
    status: doc.status,
    reference: getServiceRequestReference(doc),
    maskedInputs: displayServiceInputs(doc.maskedInputs || {}),
    claimedBy: doc.claimedBy || null,
    claimedAt: doc.claimedAt || null,
    completedAt: doc.completedAt || null,
    rejectedAt: doc.rejectedAt || null,
    rejectionReason: doc.rejectionReason || null,
    result: isBulkJob
      ? maskedBulkResult(doc.result)
      : serializeResult(doc),
    fileReference: doc.fileReference || null,
    formSlug: doc.formSlug || null,
    formVersion: doc.formVersion ?? null,
    formTitle: doc.formTitle || null,
    uploads: serializeFormUploads(doc.formUploads || []),
    mock: Boolean(doc.result?.mock),
    isBulkJob,
    requestType: doc.requestType || "service",
    ...(bulkSummary
      ? {
          inputKey: bulkSummary.inputKey,
          inputMasked: bulkSummary.inputMasked,
          maskedInput: bulkSummary.maskedInput,
          ...(bulkSummary.trackingIdMasked !== undefined
            ? {
                trackingIdMasked: bulkSummary.trackingIdMasked,
                maskedTrackingId: bulkSummary.trackingIdMasked,
              }
            : {}),
          ...(bulkSummary.ninMasked !== undefined
            ? { ninMasked: bulkSummary.ninMasked }
            : {}),
          slipFee: bulkSummary.slipFee,
          slipFeeCharged: bulkSummary.slipFeeCharged,
          slipAvailable: bulkSummary.slipAvailable,
          hasSlip: bulkSummary.hasSlip,
          refundReference: bulkSummary.refundReference,
          inputRedacted: bulkSummary.inputRedacted,
          resultRedacted: bulkSummary.resultRedacted,
          retentionRedacted: bulkSummary.retentionRedacted,
          redactedByRetention: bulkSummary.redactedByRetention,
          retention: bulkSummary.retention,
        }
      : {}),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
};

const redactForStaff = (doc) => ({
  ...doc,
  maskedInputs: doc.maskedInputs || {},
  // Staff never see raw inputs or sensitive hashes.
  sensitiveHashes: undefined,
  inputs: undefined,
});

export const createStaffRouter = (deps) => {
  const { db, client, config, logger, providerAdapter, catalogue } = deps;
  const authenticate = createAuthenticate({ db, config });
  const emailAdapter =
    deps.emailAdapter ||
    createEmailAdapter({
      provider: config.email?.provider || config.emailProvider || "console",
      apiKey: config.email?.apiKey ?? config.resendApiKey,
      from: config.email?.from ?? config.emailFrom,
    });
  const appUrl = config.email?.appUrl || config.appUrl || "http://localhost:3000";
  const router = Router();
  const inputAccessLimiter = createSensitiveAccessLimiter(config, {
    scope: "staff-input-access",
  });
  const assertNoRetentionRedaction = (request, inputsSchema = []) => {
    const entries =
      inputsSchema.length > 0
        ? inputsSchema.map((field) => [field.name, field.label || field.name])
        : Object.keys(request?.maskedInputs || {}).map((key) => [key, key]);
    for (const [name, label] of entries) {
      const stored = request?.maskedInputs?.[name];
      if (
        stored &&
        typeof stored === "object" &&
        stored.redacted === true
      ) {
        throw conflict(
          "REDACTED_BY_RETENTION",
          `The ${label} was redacted by the retention policy and can no longer be revealed.`,
        );
      }
    }
  };
  const canAccessRequestInputs = (request, actor) => {
    const isAdmin = actor?.role === "admin";
    const isAssignedStaff =
      actor?.role === "staff" &&
      request?.claimedBy?.toString() === actor?.id?.toString();
    return isAdmin || isAssignedStaff;
  };
  const resolveRequestInputSchema = async (request) => {
    const service =
      catalogue?.getServiceById?.(request.serviceId) ||
      catalogue?.services?.find((entry) => entry.id === request.serviceId);

    let inputsSchema;
    let formPayload = null;
    if (request.requestType === "bulk_job") {
      const bulkConfig = getBulkServiceConfig(service);
      inputsSchema = [getBulkJobInputField(bulkConfig)];
      if (
        request.bulk?.inputKey &&
        inputsSchema[0]?.name !== request.bulk.inputKey
      ) {
        inputsSchema = [
          {
            ...inputsSchema[0],
            name: request.bulk.inputKey,
          },
        ];
      }
    } else if (service) {
      inputsSchema = service.inputs;
    } else if (request.formSlug) {
      let snapshotFields = Array.isArray(request.formFields)
        ? request.formFields
        : [];
      if (snapshotFields.length === 0) {
        const form = await db
          .collection("forms")
          .findOne({ slug: request.formSlug });
        snapshotFields = normalizeFormFields(form || {});
      }
      inputsSchema = snapshotFields.map((entry) => ({
        ...entry,
        name: entry.key || entry.name,
      }));
      formPayload = {
        slug: request.formSlug,
        version: request.formVersion ?? null,
        title: request.formTitle || request.serviceName || null,
        fields: inputsSchema.map((entry) => ({
          key: entry.name,
          label: entry.label || entry.name,
          type: entry.type,
          sensitive: Boolean(entry.sensitive),
        })),
        uploads: serializeFormUploads(request.formUploads || []),
      };
    } else {
      throw notFound("SERVICE_NOT_FOUND", "Service definition not found.");
    }
    return { inputsSchema, formPayload };
  };
  const loadRequestById = async (req) => {
    const requestId = toObjectId(req.params.id);
    if (!requestId) {
      throw badRequest("INVALID_REQUEST_ID", "Invalid request ID.");
    }
    const request = await db
      .collection("service_requests")
      .findOne({ _id: requestId });
    if (!request) {
      throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
    }
    return request;
  };

  router.use(authenticate);

  // ---- List queue (staff see pending claims; admin sees all) ----

  router.get(
    "/queue/stats",
    requireRole("staff", "admin"),
    asyncHandler(async (req, res) => {
      const now = Date.now();
      const [pending, processing, completed, rejected, pendingTooLong] =
        await Promise.all([
          ...QUEUE_STATUSES.map((status) =>
            db.collection("service_requests").countDocuments(
              buildQueueFilter({
                role: req.user.role,
                userId: req.user.id,
                status,
                now,
              }),
            ),
          ),
          db.collection("service_requests").countDocuments(
            buildQueueFilter({
              role: req.user.role,
              userId: req.user.id,
              status: "pending",
              minAgeHours: config.pendingAlertHours ?? 24,
              now,
            }),
          ),
        ]);

      res.status(200).json({
        success: true,
        stats: { pending, processing, completed, rejected, pendingTooLong },
      });
    }),
  );

  router.get(
    "/queue",
    requireRole("staff", "admin"),
    asyncHandler(async (req, res) => {
      const parsed = listQueueSchema.safeParse({
        service: req.query.service,
        limit: req.query.limit,
        status: req.query.status,
        minAgeHours: req.query.minAgeHours,
        search: req.query.search,
        page: req.query.page,
      });
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid query parameters.");
      }

      const { service, status, minAgeHours, search, page, limit } = parsed.data;
      const filter = buildQueueFilter({
        role: req.user.role,
        userId: req.user.id,
        service,
        status,
        minAgeHours,
        search,
        searchHash: search
          ? hashSensitiveValue(search, config.identifierHashSecret)
          : null,
      });
      const now = Date.now();
      const pendingTooLongCutoff = new Date(
        now - (config.pendingAlertHours ?? 24) * 60 * 60 * 1000,
      );
      const [total, docs] = await Promise.all([
        db.collection("service_requests").countDocuments(filter),
        db
          .collection("service_requests")
          .find(filter)
          .project({
            _id: 1,
            serviceId: 1,
            resultType: 1,
            serviceName: 1,
            category: 1,
            amount: 1,
            currency: 1,
            status: 1,
            reference: 1,
            providerReference: 1,
            maskedInputs: 1,
            claimedBy: 1,
            claimedAt: 1,
            completedAt: 1,
            rejectedAt: 1,
            rejectionReason: 1,
            result: 1,
            fileReference: 1,
            formSlug: 1,
            formVersion: 1,
            formTitle: 1,
            formUploads: 1,
            requestType: 1,
            bulk: 1,
            inputHash: 1,
            trackingIdHash: 1,
            slipFee: 1,
            slipFeeChargedAt: 1,
            refundReference: 1,
            createdAt: 1,
            updatedAt: 1,
          })
          .sort({ createdAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .toArray(),
      ]);

      res.status(200).json({
        success: true,
        requests: docs.map((doc) => ({
          ...serializeServiceRequest(doc),
          pendingTooLong:
            doc.status === "pending" &&
            Boolean(doc.createdAt) &&
            new Date(doc.createdAt) <= pendingTooLongCutoff,
        })),
        count: docs.length,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      });
    }),
  );

  router.get(
    "/queue/:id/inputs",
    requireRole("staff", "admin"),
    inputAccessLimiter,
    asyncHandler(async (req, res) => {
      const request = await loadRequestById(req);
      if (!canAccessRequestInputs(request, req.user)) {
        throw forbidden(
          "FORBIDDEN",
          "Only the assigned staff member or an admin can decrypt request inputs.",
        );
      }
      const { inputsSchema, formPayload } = await resolveRequestInputSchema(request);
      assertNoRetentionRedaction(request, inputsSchema);
      const inputs = await decryptServiceInputs({
        db,
        request,
        actor: req.user,
        inputs: inputsSchema,
        fieldEncryptionKey: config.fieldEncryptionKey,
      });
      res.status(200).json({
        success: true,
        inputs,
        ...(formPayload ? { form: formPayload } : {}),
      });
    }),
  );

  const handleInputAccess = (accessType) =>
    asyncHandler(async (req, res) => {
      const request = await loadRequestById(req);
      if (!canAccessRequestInputs(request, req.user)) {
        throw forbidden(
          "FORBIDDEN",
          "Only the assigned staff member or an admin can reveal request inputs.",
        );
      }
      let payload;
      if (request.requestType === "bulk_job") {
        const { inputKey, input } = revealBulkJobInputValue({
          job: request,
          config,
        });
        payload = {
          inputKey,
          input,
          inputs: { [inputKey]: input },
        };
        await logBulkJobInputAccess({
          db,
          actor: req.user,
          job: request,
          action:
            accessType === "copy"
              ? "bulk_job.input_copied"
              : "bulk_job.input_revealed",
          accessType,
        });
      } else {
        const { inputsSchema, formPayload } =
          await resolveRequestInputSchema(request);
        assertNoRetentionRedaction(request, inputsSchema);
        const inputs = await decryptServiceInputs({
          db,
          request,
          actor: req.user,
          inputs: inputsSchema,
          fieldEncryptionKey: config.fieldEncryptionKey,
        });
        const inputKey = inputsSchema?.[0]?.name || Object.keys(inputs)[0] || null;
        const input = inputKey ? inputs[inputKey] : "";
        payload = {
          inputKey,
          input,
          inputs,
          ...(formPayload ? { form: formPayload } : {}),
        };
        await logAudit(db, {
          actorId: req.user.id,
          actorRole: req.user.role,
          action:
            accessType === "copy"
              ? "service.input_copied"
              : "service.input_revealed",
          resourceType: "service_request",
          resourceId: request._id,
          serviceId: request.serviceId,
          metadata: {
            serviceId: request.serviceId,
            inputKey,
            accessType,
          },
        });
      }
      res.status(200).json({ success: true, ...payload });
    });

  const revealInputHandler = handleInputAccess("reveal");
  const copyInputHandler = handleInputAccess("copy");
  router.post(
    "/queue/:id/reveal-input",
    requireRole("staff", "admin"),
    inputAccessLimiter,
    revealInputHandler,
  );
  router.get(
    "/queue/:id/reveal-input",
    requireRole("staff", "admin"),
    inputAccessLimiter,
    revealInputHandler,
  );
  router.post(
    "/queue/:id/copy-input",
    requireRole("staff", "admin"),
    inputAccessLimiter,
    copyInputHandler,
  );
  router.get(
    "/queue/:id/copy-input",
    requireRole("staff", "admin"),
    inputAccessLimiter,
    copyInputHandler,
  );

  // ---- Claim a pending request (atomic, one staff only) ----

  router.post(
    "/queue/:id/claim",
    validateBody(claimSchema),
    asyncHandler(async (req, res) => {
      if (!["staff", "admin"].includes(req.user.role)) {
        throw forbidden("STAFF_ONLY", "Only staff can claim requests.");
      }

      const requestId = toObjectId(req.params.id);
      if (!requestId) {
        throw badRequest("INVALID_REQUEST_ID", "Invalid request ID.");
      }

      const now = new Date();
      const updated = await db
        .collection("service_requests")
        .findOneAndUpdate(
          {
            _id: requestId,
            status: "pending",
            claimedBy: null,
          },
          {
            $set: {
              claimedBy: req.user.id,
              claimedAt: now,
              status: "processing",
              updatedAt: now,
            },
          },
          { returnDocument: "after" },
        );

      if (!updated) {
        const existing = await db
          .collection("service_requests")
          .findOne({ _id: requestId });
        if (!existing) {
          throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
        }
        throw conflict(
          "REQUEST_ALREADY_CLAIMED",
          "This request has already been claimed or is no longer pending.",
        );
      }

      const request = await db.collection("service_requests").findOne({ _id: requestId });
      if (request?.userId) {
        const user = await db.collection("users").findOne({ _id: request.userId });
        if (user?.email) {
          await sendEmailSafely({
            emailAdapter,
            logger,
            type: "request_claimed",
            to: user.email,
            message: {
              subject: "Request claimed — DosaClick",
              text: `Your DosaClick service request (reference: ${getServiceRequestReference(request)}) has been claimed by a staff member. Status is now "processing".`,
            },
            metadata: { requestId: requestId.toHexString() },
          });
        }
      }

      await createRequestNotification({
        db,
        request: updated,
        type: "claimed",
        createdAt: now,
      });

      await logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "staff.claimed",
        resourceType: "service_request",
        resourceId: requestId,
        metadata: { serviceId: updated.serviceId },
      });

      res.status(200).json({
        success: true,
        request: serializeServiceRequest(updated),
      });
    }),
  );

  // ---- Complete a claimed request with result or file reference ----

  router.post(
    "/queue/:id/complete",
    receiveCompletionUpload,
    parseCompletionMultipart,
    validateBody(completeSchema),
    asyncHandler(async (req, res) => {
      if (!["staff", "admin"].includes(req.user.role)) {
        throw forbidden("STAFF_ONLY", "Only staff can complete requests.");
      }

      const requestId = toObjectId(req.params.id);
      if (!requestId) {
        throw badRequest("INVALID_REQUEST_ID", "Invalid request ID.");
      }

      const { result } = req.body;
      const currentRequest = await db.collection("service_requests").findOne({
        _id: requestId,
        status: "processing",
        ...(req.user.role === "admin" ? {} : { claimedBy: req.user.id }),
      });
      if (!currentRequest) {
        const existing = await db
          .collection("service_requests")
          .findOne({ _id: requestId });
        if (!existing) {
          throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
        }
        throw conflict(
          "REQUEST_NOT_CLAIMED",
          "This request is not claimed by you or is not pending.",
        );
      }

      const service = catalogue?.getServiceById?.(currentRequest.serviceId) ||
        catalogue?.services?.find(
          (entry) => entry.id === currentRequest.serviceId,
        );
      const isBulkJob = currentRequest.requestType === "bulk_job";
      const resultType = isBulkJob
        ? null
        : currentRequest.resultType || service?.resultType || null;
      const encryptedResultField = (value, masked = "[REDACTED]") => ({
        encrypted: true,
        masked,
        ...encryptValue(value, config.fieldEncryptionKey),
      });
      const bulkConfig = isBulkJob ? getBulkServiceConfig(service) : null;
      const requiresSlip = bulkConfig ? bulkConfig.requiresSlip !== false : isBulkJob;
      const requiresDateOfBirth = Boolean(bulkConfig?.requiresDateOfBirth);
      const requiresMessage = Boolean(bulkConfig?.requiresMessage);
      const requiredResultKeys = new Set(
        (bulkConfig?.resultFields || [])
          .filter((field) => field.optional === false)
          .map((field) => field.key),
      );
      const requiresNin = requiredResultKeys.has("nin");
      const requiresOldTrackingId = requiredResultKeys.has("oldTrackingId");
      let safeResult;
      if (isBulkJob) {
        // Slip-based bulk services (NIN Personalization) require the official
        // PDF uploaded by staff/admin. Validation (NIN Validation, Mod
        // Validation) and IPE Clearance accept an optional result file.
        if (req.file) {
          const extension = path.extname(req.file.originalname || "").toLowerCase();
          if (requiresSlip && extension !== ".pdf") {
            throw badRequest(
              "INVALID_SLIP_TYPE",
              "The official slip must be a PDF file.",
            );
          }
          if (
            !requiresSlip &&
            ![".pdf", ".jpg", ".png"].includes(extension)
          ) {
            throw badRequest(
              "INVALID_UPLOAD_TYPE",
              "The result file must be a PDF, JPG, or PNG file.",
            );
          }
          if (
            requiresSlip &&
            (hasValidFileSignature(req.file) === false ||
              req.file.buffer.subarray(0, 5).toString("ascii") !== "%PDF-")
          ) {
            throw badRequest(
              "INVALID_UPLOAD_CONTENT",
              "The uploaded slip is not a valid PDF file.",
            );
          }
        } else if (requiresSlip && !req.body.fileReference) {
          throw badRequest(
            "SLIP_REQUIRED",
            "Upload the official slip PDF before completing this job.",
          );
        }
        if (
          requiresSlip &&
          req.body.fileReference &&
          !/\.pdf$/i.test(String(req.body.fileReference))
        ) {
          throw badRequest(
            "INVALID_SLIP_TYPE",
            "The official slip must be a PDF file.",
          );
        }

        const rawResult =
          result && typeof result === "object" && !Array.isArray(result)
            ? { ...result }
            : {};
        const name = String(req.body.name ?? rawResult.name ?? "").trim();
        const nin = String(req.body.nin ?? rawResult.nin ?? "").trim();
        const dateOfBirth = String(
          req.body.dateOfBirth ?? rawResult.dateOfBirth ?? "",
        ).trim();
        const oldTrackingId = String(
          req.body.oldTrackingId ?? rawResult.oldTrackingId ?? "",
        ).trim();
        delete rawResult.name;
        delete rawResult.nin;
        delete rawResult.dateOfBirth;
        delete rawResult.oldTrackingId;
        const parsedStandardResult =
          result === undefined || Object.keys(rawResult).length === 0
            ? {
                success: true,
                data: {
                  title:
                    bulkConfig?.completionTitle ||
                    "NIN Personalization completed",
                },
              }
            : standardCompletionResultSchema.safeParse(rawResult);
        if (!parsedStandardResult.success) {
          throw badRequest(
            "INVALID_COMPLETION_RESULT",
            "The completion result is invalid.",
          );
        }
        const fieldErrors = {};
        const message = String(parsedStandardResult.data.message ?? "").trim();
        if (name && !/^[A-Za-z][A-Za-z\s'-]{1,79}$/.test(name)) {
          fieldErrors.name = "Enter a valid name (2-80 letters).";
        }
        if (requiresNin && !nin) {
          fieldErrors.nin = "NIN is required.";
        } else if (nin && !/^\d{11}$/.test(nin)) {
          fieldErrors.nin = "Enter a valid 11-digit NIN.";
        }
        if (requiresDateOfBirth && !dateOfBirth) {
          fieldErrors.dateOfBirth =
            "Enter a valid date of birth (YYYY-MM-DD).";
        } else if (dateOfBirth && !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
          fieldErrors.dateOfBirth =
            "Enter a valid date of birth (YYYY-MM-DD).";
        }
        if (requiresOldTrackingId && !oldTrackingId) {
          fieldErrors.oldTrackingId = "Old tracking ID is required.";
        } else if (
          oldTrackingId &&
          !/^[A-Za-z0-9-]{4,60}$/.test(oldTrackingId)
        ) {
          fieldErrors.oldTrackingId = "Enter a valid old tracking ID.";
        }
        if (requiresMessage && !message) {
          fieldErrors.message = "Enter a message for the customer.";
        }
        if (Object.keys(fieldErrors).length > 0) {
          throw unprocessable(
            "VALIDATION_ERROR",
            "Please check the submitted details.",
            { fields: fieldErrors },
          );
        }
        safeResult = { ...parsedStandardResult.data };
        if (parsedStandardResult.data.message !== undefined) {
          safeResult.message = message;
        }
        if (name) {
          safeResult.name = encryptedResultField(name, maskIdentifier(name));
        }
        if (nin) {
          safeResult.nin = encryptedResultField(nin, maskIdentifier(nin));
        }
        if (dateOfBirth) {
          safeResult.dateOfBirth = encryptedResultField(
            dateOfBirth,
            maskIdentifier(dateOfBirth),
          );
        }
        if (oldTrackingId) {
          safeResult.oldTrackingId = encryptedResultField(
            oldTrackingId,
            maskIdentifier(oldTrackingId),
          );
        }
      } else if (resultType === "pin") {
        const parsedPinResult = pinCompletionResultSchema.safeParse(result);
        if (
          !parsedPinResult.success ||
          req.file ||
          req.body.fileReference
        ) {
          throw badRequest(
            "INVALID_PIN_RESULT",
            "A PIN result requires a PIN (and serial for WAEC services).",
          );
        }
        const stockConfig = getStockServiceConfig(currentRequest.serviceId);
        const requiresSerial = stockConfig
          ? stockConfig.requiresSerial
          : String(currentRequest.serviceId || "").startsWith("waec-");
        const serial = parsedPinResult.data.serial?.trim() || null;
        const pin = parsedPinResult.data.pin.trim();
        if (requiresSerial && !serial) {
          throw badRequest(
            "INVALID_PIN_RESULT",
            "A PIN result requires a serial and PIN for this service.",
          );
        }
        if (!pin || (serial && /[\r\n\t]/.test(serial)) || /[\r\n\t]/.test(pin)) {
          throw badRequest("INVALID_PIN_RESULT", "The PIN result is invalid.");
        }
        safeResult = {
          type: "pin",
          title: "PIN ready",
          pin: encryptedResultField(pin),
          ...(serial ? { serial: encryptedResultField(serial) } : {}),
        };
      } else {
        const parsedStandardResult =
          standardCompletionResultSchema.safeParse(result);
        if (!parsedStandardResult.success) {
          throw badRequest(
            "INVALID_COMPLETION_RESULT",
            "The completion result is invalid.",
          );
        }
        safeResult = parsedStandardResult.data;
      }

      let uploadedPath = null;
      if (req.file) {
        if (!hasValidFileSignature(req.file)) {
          throw badRequest(
            "INVALID_UPLOAD_CONTENT",
            "The completion attachment does not match its file type.",
          );
        }
        const filename = `${randomUUID()}${path.extname(req.file.originalname).toLowerCase()}`;
        uploadedPath = path.join(uploadDir, filename);
        await fs.promises.writeFile(uploadedPath, req.file.buffer, {
          flag: "wx",
        });
        req.fileReference = `/api/downloads/${filename}`;
      }

      const fileReference = req.fileReference || req.body.fileReference || null;
      const filename = fileReference?.match(/^\/api\/downloads\/(.+)$/)?.[1];
      const filePath = filename ? resolveUploadPath(filename) : null;
      if (requiresSlip && !fileReference) {
        if (uploadedPath) await fs.promises.unlink(uploadedPath);
        throw badRequest(
          "SLIP_REQUIRED",
          "Upload the official slip PDF before completing this job.",
        );
      }
      if (fileReference && (!filePath || !fs.existsSync(filePath))) {
        if (uploadedPath) await fs.promises.unlink(uploadedPath);
        throw badRequest(
          "INVALID_FILE_REFERENCE",
          "The result file is missing or has an invalid reference.",
        );
      }

      const now = new Date();
      const updated = await db
        .collection("service_requests")
        .findOneAndUpdate(
          {
            _id: requestId,
            status: "processing",
            ...(req.user.role === "admin" ? {} : { claimedBy: req.user.id }),
          },
          {
            $set: {
              status: "completed",
              result: safeResult,
              resultType: resultType || null,
              fileReference,
              completedAt: now,
              updatedAt: now,
            },
          },
          { returnDocument: "after" },
        );

      if (!updated) {
        if (uploadedPath) await fs.promises.unlink(uploadedPath);
        const existing = await db
          .collection("service_requests")
          .findOne({ _id: requestId });
        if (!existing) {
          throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
        }
        throw conflict(
          "REQUEST_NOT_CLAIMED",
          "This request is not claimed by you or is not pending.",
        );
      }

      await createRequestNotification({
        db,
        request: updated,
        type: "completed",
        createdAt: now,
      });

      await logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "staff.completed",
        resourceType: "service_request",
        resourceId: requestId,
        metadata: {
          serviceId: updated.serviceId,
          amount: updated.amount,
          fileReference,
        },
      });

      // Best-effort notification; a failed email must not undo completion.
      if (updated?.userId) {
        const user = await db.collection("users").findOne({ _id: updated.userId });
        if (user?.email) {
          await sendEmailSafely({
            emailAdapter,
            logger,
            type: "request_completed",
            to: user.email,
            message: buildRequestCompletedEmail({
              name: user.name,
              serviceName: updated.serviceName,
              reference: getServiceRequestReference(updated),
              appUrl,
            }),
            metadata: { requestId: requestId.toHexString() },
          });
        }
      }

      res.status(200).json({
        success: true,
        request: serializeServiceRequest(updated),
      });
    }),
  );

  // ---- Reject a claimed request with reason (auto refund) ----

  router.post(
    "/queue/:id/reject",
    validateBody(rejectSchema),
    asyncHandler(async (req, res) => {
      if (!["staff", "admin"].includes(req.user.role)) {
        throw forbidden("STAFF_ONLY", "Only staff can reject requests.");
      }

      const requestId = toObjectId(req.params.id);
      if (!requestId) {
        throw badRequest("INVALID_REQUEST_ID", "Invalid request ID.");
      }

      const { reason } = req.body;
      const now = new Date();

      const request = await db
        .collection("service_requests")
        .findOne({ _id: requestId });
      if (!request) {
        throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
      }

      if (
        request.status !== "processing" ||
        (req.user.role !== "admin" &&
          toObjectIdString(request.claimedBy) !== req.user.id)
      ) {
        throw conflict(
          "REQUEST_NOT_CLAIMED",
          "This request is not claimed by you or is not processing.",
        );
      }

      // Refund the wallet debit (idempotent — won't refund twice).
      const { refundFailedRequest } = await import("../services/serviceRequests.js");
      const refund = await refundFailedRequest({
        db,
        client,
        logger,
        requestId,
        userId: request.userId,
        userRole: "user",
        service: {
          id: request.serviceId,
          name: request.serviceName,
        },
        amount: request.amount,
        currency: request.currency,
      });

      const updated = await db
        .collection("service_requests")
        .findOneAndUpdate(
          {
            _id: requestId,
            status: "refunded",
            ...(req.user.role === "admin" ? {} : { claimedBy: req.user.id }),
          },
          {
            $set: {
              status: "rejected",
              rejectionReason: reason,
              rejectedAt: now,
              updatedAt: now,
            },
          },
          { returnDocument: "after" },
        );

      if (!updated) {
        const existing = await db
          .collection("service_requests")
          .findOne({ _id: requestId });
        if (!existing) {
          throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
        }
        throw conflict(
          "REQUEST_ALREADY_REJECTED",
          "This request has already been rejected.",
        );
      }

      await createRequestNotification({
        db,
        request: updated,
        type: "rejected",
        createdAt: now,
      });

      await logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "staff.rejected",
        resourceType: "service_request",
        resourceId: requestId,
        metadata: {
          serviceId: request.serviceId,
          amount: request.amount,
          reason,
          refundReference: refund.refundReference,
        },
      });

      // Best-effort notification; a failed email must not undo the rejection.
      if (updated?.userId) {
        const user = await db.collection("users").findOne({ _id: updated.userId });
        if (user?.email) {
          await sendEmailSafely({
            emailAdapter,
            logger,
            type: "request_failed",
            to: user.email,
            message: buildRequestFailedEmail({
              name: user.name,
              serviceName: updated.serviceName || request.serviceName,
              reference: getServiceRequestReference(updated),
              reason,
              refundReference: refund.refundReference,
              appUrl,
            }),
            metadata: { requestId: requestId.toHexString() },
          });
        }
      }

      res.status(200).json({
        success: true,
        request: serializeServiceRequest(updated),
        refundReference: refund.refundReference,
        balanceAfter: refund.balanceAfter,
      });
    }),
  );

  // ---- Admin reassign a claimed request to another staff ----

  router.post(
    "/queue/:id/reassign",
    validateBody(reassignSchema),
    asyncHandler(async (req, res) => {
      if (req.user.role !== "admin") {
        throw forbidden("ADMIN_ONLY", "Only admins can reassign requests.");
      }

      const requestId = toObjectId(req.params.id);
      if (!requestId) {
        throw badRequest("INVALID_REQUEST_ID", "Invalid request ID.");
      }

      const { staffId } = req.body;
      const staffUserId = toObjectId(staffId);
      if (!staffUserId) {
        throw badRequest("INVALID_STAFF_ID", "Invalid staff ID.");
      }
      const normalizedStaffId = staffUserId.toHexString();

      const staffUser = await db.collection("users").findOne({ _id: staffUserId });
      if (!staffUser || !["staff", "admin"].includes(staffUser.role)) {
        throw notFound("STAFF_NOT_FOUND", "Staff user not found.");
      }

      const currentRequest = await db
        .collection("service_requests")
        .findOne({ _id: requestId });
      if (!currentRequest) {
        throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
      }
      if (currentRequest.status !== "processing" || !currentRequest.claimedBy) {
        throw conflict(
          "REQUEST_NOT_REASSIGNABLE",
          "This request is not claimed and cannot be reassigned.",
        );
      }

      if (toObjectIdString(currentRequest.claimedBy) === normalizedStaffId) {
        res.status(200).json({
          success: true,
          request: serializeServiceRequest(currentRequest),
          idempotentReplay: true,
        });
        return;
      }

      const now = new Date();
      const updated = await db
        .collection("service_requests")
        .findOneAndUpdate(
          {
            _id: requestId,
            status: "processing",
            claimedBy: currentRequest.claimedBy,
          },
          {
            $set: {
              claimedBy: normalizedStaffId,
              claimedAt: now,
              updatedAt: now,
            },
          },
          { returnDocument: "after" },
        );

      if (!updated) {
        const existing = await db
          .collection("service_requests")
          .findOne({ _id: requestId });
        if (!existing) {
          throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
        }
        throw conflict(
          "REQUEST_NOT_REASSIGNABLE",
          "This request is not pending and cannot be reassigned.",
        );
      }

      await logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "admin.reassigned",
        resourceType: "service_request",
        resourceId: requestId,
        metadata: {
          previousStaffId: currentRequest.claimedBy,
          newStaffId: normalizedStaffId,
        },
      });

      res.status(200).json({
        success: true,
        request: serializeServiceRequest(updated),
      });
    }),
  );

  // ---- Download a completed request result file ----

  router.get(
    "/downloads/:filename",
    checkDownloadSignature(config.jwt.accessSecret),
    asyncHandler(async (req, res) => {
      const { filename } = req.params;

      // Check that the requesting user is the request owner or an admin
      const request = await db
        .collection("service_requests")
        .findOne({ fileReference: `/api/downloads/${filename}` });

      const isOwner =
        request?.userId?.toString() === req.user.id || req.user.role === "admin";

      if (!isOwner) {
        throw forbidden(
          "FORBIDDEN",
          "You do not have permission to download this file.",
        );
      }

      if (!fs.existsSync(req.downloadPath)) {
        throw notFound("FILE_NOT_FOUND", "File not found.");
      }

      res.download(req.downloadPath, filename);
    }),
  );

  return router;
};
