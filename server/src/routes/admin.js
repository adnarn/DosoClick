import { Router } from "express";
import { z } from "zod";
import multer from "multer";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate, requireRole } from "../middleware/auth.js";
import { createSensitiveAccessLimiter } from "../middleware/rateLimit.js";
import { validateBody } from "../middleware/validate.js";
import {
  AppError,
  badRequest,
  conflict,
  forbidden,
  isDuplicateKeyError,
  notFound,
  paymentRequired,
} from "../utils/errors.js";
import {
  createUser,
  findUserByEmail,
  normalizeEmail,
  updateUserStatus,
  clearFailedLogins,
  validatePassword,
} from "../services/users.js";
import { creditWallet, debitWallet, getWallet } from "../services/ledger.js";
import { logAudit } from "../services/audit.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";
import { defaultCatalogue } from "../config/catalogue.js";
import {
  getServiceRequestReference,
  refundFailedRequest,
} from "../services/serviceRequests.js";
import { displayServiceInputs } from "../utils/encryption.js";
import { normalizeFormFields } from "../services/forms.js";
import { serializeFormUploads } from "../services/formUploads.js";
import { resetUserPassword } from "../services/emailVerification.js";
import { serializeAuditLog } from "../services/audit.js";
import { syncReservedAccountTransactions } from "../services/monnifyPayments.js";
import {
  BULK_FAILED_STATUSES,
  BULK_PROCESSING_STATUSES,
  decryptBulkJobInput,
  decryptBulkJobTrackingId,
  getBulkJobResultCopy,
  getBulkService,
  getMaskedBulkJobInput,
  getSlipFeeForService,
  logAdminTrackingIdCopied,
  logBulkJobInputAccess,
  resolveBulkJobInputKey,
  revealBulkJobInputValue,
  serializeBulkJob,
  setSlipFeeForService,
} from "../services/bulkJobs.js";
import { hashSensitiveValue } from "../utils/hash.js";
import {
  addSinglePinStockItem,
  disablePinStockItem,
  importPinStockCsv,
  listPinStock,
  previewPinStockCsv,
  refundFaultyPinStockItem,
  replaceFaultyPinStockItem,
} from "../services/pinStock.js";

const emailSchema = z
  .string()
  .trim()
  .min(1, "Email is required.")
  .max(254, "Email is too long.")
  .email("Enter a valid email address.");

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(128, "Password must be at most 128 characters.");

const roleSchema = z.enum(["user", "staff", "admin"]);
const statusSchema = z.enum(["active", "suspended"]);

const createAdminUserSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    name: z.string().trim().min(1, "Name is required.").max(80),
    phone: z.string().trim().max(20, "Phone number is too long.").optional(),
    role: roleSchema.default("staff"),
    status: statusSchema.default("active"),
  })
  .strict();

const listUsersSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    search: z.string().trim().max(100).optional(),
    role: roleSchema.optional(),
    status: statusSchema.optional(),
  })
  .strict();

const webhookEventsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const listAdminRequestsSchema = z
  .object({
    service: z.string().trim().min(1).max(100).optional(),
    status: z
      .enum([
        "pending",
        "processing",
        "completed",
        "rejected",
        "refunded",
        "cancelled",
      ])
      .optional(),
    search: z.string().trim().max(120).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const changeRoleSchema = z
  .object({
    role: roleSchema,
  })
  .strict();

const changeStatusSchema = z
  .object({
    status: statusSchema,
  })
  .strict();

const resetPasswordSchema = z
  .object({
    password: passwordSchema,
  })
  .strict();

const updateUserSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required.").max(80).optional(),
    email: emailSchema.optional(),
    phone: z
      .union([z.string().trim().max(20, "Phone number is too long."), z.null()])
      .optional(),
    role: roleSchema.optional(),
    status: statusSchema.optional(),
    password: passwordSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided.",
  });

const adjustWalletSchema = z
  .object({
    amount: z.coerce.number().int().min(1, "Amount must be positive."),
    reason: z.string().trim().min(1, "Reason is required.").max(500),
    type: z.enum(["credit", "debit"]),
  })
  .strict();

const servicePriceSchema = z
  .object({
    price: z.coerce.number().int().min(0, "Price must be non-negative."),
    enabled: z.boolean().optional(),
    slipFee: z.coerce
      .number()
      .int()
      .min(0, "Slip fee must be non-negative.")
      .optional(),
  })
  .strict();

const adminBulkJobsQuerySchema = z
  .object({
    service: z.string().trim().min(1).max(100).optional(),
    serviceId: z.string().trim().min(1).max(100).optional(),
    status: z
      .enum(["pending", "processing", "completed", "rejected", "refunded", "failed"])
      .optional(),
    search: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const adminSlipFeeSchema = z
  .object({
    serviceId: z.string().trim().min(1).max(100).optional(),
    fee: z.coerce.number().int().min(0, "Slip fee must be non-negative.").optional(),
    slipFee: z.coerce.number().int().min(0, "Slip fee must be non-negative.").optional(),
  })
  .strict()
  .refine(
    (value) => value.fee !== undefined || value.slipFee !== undefined,
    { message: "Slip fee is required." },
  );

const pinStockListQuerySchema = z
  .object({
    serviceId: z.string().trim().max(100).optional(),
    status: z.enum(["available", "sold", "disabled"]).optional(),
    batch: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const pinStockAddSchema = z
  .object({
    serviceId: z.string().trim().max(100).optional(),
    service: z.string().trim().max(100).optional(),
    pin: z.string().max(500).optional(),
    token: z.string().max(500).optional(),
    serial: z.string().max(200).optional(),
    batch: z.string().max(100).optional(),
    costPrice: z.coerce.number().min(0).max(1_000_000_000).optional(),
  })
  .strict();

const pinStockReasonSchema = z
  .object({
    reason: z.string().trim().min(1, "Reason is required.").max(500),
  })
  .strict();

const pinStockCsvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
});

const extractPinStockCsvInput = (req) => {
  const body = req.body || {};
  const file = Array.isArray(req.files)
    ? req.files[0]
    : req.file;
  const csv =
    file?.buffer?.toString("utf8") ??
    (typeof body.csv === "string" ? body.csv : "");
  const serviceId =
    String(body.serviceId ?? body.service ?? "").trim() || undefined;
  const batch = String(body.batch ?? "").trim() || undefined;
  const rawCost = body.costPrice ?? body.cost ?? "";
  const costText = String(rawCost).trim();
  let costPrice;
  if (costText !== "") {
    const parsedCost = Number(costText);
    if (
      !Number.isFinite(parsedCost) ||
      parsedCost < 0 ||
      parsedCost > 1_000_000_000
    ) {
      throw badRequest("VALIDATION_ERROR", "Cost price is invalid.");
    }
    costPrice = parsedCost;
  }
  return { csv, serviceId, batch, costPrice };
};

const refundRequestSchema = z
  .object({
    reason: z.string().trim().min(1, "Reason is required.").max(500),
  })
  .strict();

const serializeUser = (user) => ({
  id: toObjectIdString(user._id),
  email: user.email,
  name: user.name,
  role: user.role,
  status: user.status || "active",
  emailVerified: Boolean(user.emailVerified),
  phone: user.phone || null,
  failedLoginCount: user.failedLoginCount || 0,
  lockedUntil: user.lockedUntil || null,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const loadUsersById = async (db, ids) => {
  const objectIds = new Map();
  ids.forEach((id) => {
    const objectId = toObjectId(id);
    if (objectId) objectIds.set(objectId.toHexString(), objectId);
  });

  if (objectIds.size === 0) return new Map();
  const users = await db
    .collection("users")
    .find({ _id: { $in: [...objectIds.values()] } })
    .project({ _id: 1, name: 1, email: 1, role: 1 })
    .toArray();
  return new Map(users.map((user) => [toObjectIdString(user._id), user]));
};

const serializeAdminRequest = (doc, usersById, pendingTooLongCutoff) => {
  const id = toObjectIdString(doc._id);
  const user = usersById.get(toObjectIdString(doc.userId));
  const assignedToId = toObjectIdString(doc.claimedBy);
  const assignedTo = assignedToId ? usersById.get(assignedToId) : null;
  const isBulkJob = doc.requestType === "bulk_job";
  const bulkSummary = isBulkJob ? serializeBulkJob(doc) : null;
  const formFields = doc.formSlug
    ? normalizeFormFields({ fields: doc.formFields || [] }).map((entry) => ({
        key: entry.key,
        label: entry.label,
        type: entry.type,
        sensitive: Boolean(entry.sensitive),
      }))
    : [];
  const formUploads = doc.formSlug
    ? serializeFormUploads(doc.formUploads || [])
    : [];

  return {
    id,
    reference: getServiceRequestReference(doc) || id,
    serviceId: doc.serviceId || null,
    resultType: doc.resultType || null,
    serviceName: doc.serviceName || null,
    userName: user?.name || null,
    userEmail: user?.email || null,
    status: doc.status,
    maskedInputs: displayServiceInputs(doc.maskedInputs || {}),
    form: doc.formSlug
      ? {
          slug: doc.formSlug,
          title: doc.formTitle || doc.serviceName || null,
          version: doc.formVersion ?? null,
          fields: formFields,
          uploads: formUploads,
        }
      : null,
    formSlug: doc.formSlug || null,
    formVersion: doc.formVersion ?? null,
    formTitle: doc.formTitle || null,
    uploads: formUploads,
    price: doc.amount ?? doc.price ?? null,
    assignedTo: assignedToId
      ? {
          id: assignedToId,
          name: assignedTo?.name || null,
          email: assignedTo?.email || null,
        }
      : null,
    message:
      doc.rejectionReason ||
      doc.error?.message ||
      doc.note ||
      null,
    refundReference: doc.refundReference || null,
    isBulkJob,
    requestType: doc.requestType || "service",
    ...(bulkSummary
      ? {
          trackingIdMasked: bulkSummary.trackingIdMasked,
          slipFee: bulkSummary.slipFee,
          slipFeeCharged: bulkSummary.slipFeeCharged,
          slipAvailable: bulkSummary.slipAvailable,
          hasSlip: bulkSummary.hasSlip,
          result: bulkSummary.result,
        }
      : {}),
    pendingTooLong:
      doc.status === "pending" &&
      Boolean(doc.createdAt) &&
      new Date(doc.createdAt) <= pendingTooLongCutoff,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
};

const countAdmins = async (db) =>
  db.collection("users").countDocuments({ role: "admin" });

const auditAdmin = async ({
  db,
  actorId,
  actorRole,
  action,
  targetUserId,
  before,
  after,
  metadata,
}) => {
  await logAudit(db, {
    actorId,
    actorRole,
    action,
    resourceType: "user",
    resourceId: targetUserId,
    metadata: {
      ...(metadata || {}),
      before: redactForAudit(before),
      after: redactForAudit(after),
    },
  });
};

const redactForAudit = (value) => {
  if (!value || typeof value !== "object") return value;
  const out = { ...value };
  delete out.passwordHash;
  return out;
};

export const createAdminRouter = (deps) => {
  const { db, client, config, logger, monnifyClient } = deps;
  const authenticate = createAuthenticate({ db, config });
  const router = Router();
  const adminTrackingCopyLimiter = createSensitiveAccessLimiter(config, {
    scope: "admin-tracking-id-copy",
  });
  const adminResultCopyLimiter = createSensitiveAccessLimiter(config, {
    scope: "admin-result-copy",
  });
  const adminInputAccessLimiter = createSensitiveAccessLimiter(config, {
    scope: "admin-input-access",
  });

  router.use(authenticate);
  router.use(requireRole("admin"));

  router.get(
    "/webhook-events",
    asyncHandler(async (req, res) => {
      const parsed = webhookEventsQuerySchema.safeParse({
        limit: req.query.limit,
      });
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid query parameters.");
      }
      const events = await db
        .collection("audit_logs")
        .find({ action: "wallet.funding.review_required" })
        .sort({ createdAt: -1, _id: -1 })
        .limit(parsed.data.limit)
        .toArray();
      res.status(200).json({
        success: true,
        events: events.map(serializeAuditLog),
      });
    }),
  );

  router.get(
    "/requests",
    asyncHandler(async (req, res) => {
      const parsed = listAdminRequestsSchema.safeParse({
        service: req.query.service,
        status: req.query.status,
        search: req.query.search,
        from: req.query.from,
        to: req.query.to,
        page: req.query.page,
        limit: req.query.limit,
      });
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid query parameters.");
      }

      const { service, status, search, from, to, page, limit } = parsed.data;
      if (from && to && from > to) {
        throw badRequest("VALIDATION_ERROR", "The from date must be before the to date.");
      }

      const filter = {};
      if (service) filter.serviceId = service;
      if (status) filter.status = status;
      if (from || to) {
        filter.createdAt = {};
        if (from) filter.createdAt.$gte = from;
        if (to) filter.createdAt.$lte = to;
      }

      if (search) {
        const regex = new RegExp(escapeRegex(search), "i");
        const conditions = [
          { providerReference: regex },
          { reference: regex },
          { trackingIdHash: hashSensitiveValue(search, config.identifierHashSecret) },
        ];
        const requestId = toObjectId(search);
        if (requestId) conditions.push({ _id: requestId });

        const matchingUsers = await db
          .collection("users")
          .find({ email: { $regex: regex } })
          .project({ _id: 1 })
          .toArray();
        if (matchingUsers.length > 0) {
          conditions.push({
            userId: { $in: matchingUsers.map((user) => user._id) },
          });
        }
        filter.$or = conditions;
      }

      const pendingTooLongCutoff = new Date(
        Date.now() - (config.pendingAlertHours ?? 24) * 60 * 60 * 1000,
      );
      const projection = {
        _id: 1,
        serviceId: 1,
        resultType: 1,
        providerReference: 1,
        reference: 1,
        serviceName: 1,
        userId: 1,
        status: 1,
        maskedInputs: 1,
        amount: 1,
        price: 1,
        claimedBy: 1,
        rejectionReason: 1,
        error: 1,
        note: 1,
        refundReference: 1,
        formSlug: 1,
        formVersion: 1,
        formTitle: 1,
        formFields: 1,
        formUploads: 1,
        result: 1,
        requestType: 1,
        bulk: 1,
        trackingIdHash: 1,
        fileReference: 1,
        slipFee: 1,
        slipFeeChargedAt: 1,
        createdAt: 1,
        updatedAt: 1,
      };
      const [total, docs] = await Promise.all([
        db.collection("service_requests").countDocuments(filter),
        db
          .collection("service_requests")
          .find(filter)
          .project(projection)
          .sort({ createdAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .toArray(),
      ]);
      const usersById = await loadUsersById(
        db,
        docs.flatMap((doc) => [doc.userId, doc.claimedBy]),
      );

      res.status(200).json({
        success: true,
        requests: docs.map((doc) =>
          serializeAdminRequest(doc, usersById, pendingTooLongCutoff),
        ),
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
    "/requests/:id",
    asyncHandler(async (req, res) => {
      const requestId = toObjectId(req.params.id);
      if (!requestId) {
        throw badRequest("INVALID_REQUEST_ID", "Invalid request ID.");
      }

      const projection = {
        _id: 1,
        serviceId: 1,
        resultType: 1,
        providerReference: 1,
        reference: 1,
        serviceName: 1,
        userId: 1,
        status: 1,
        maskedInputs: 1,
        amount: 1,
        price: 1,
        claimedBy: 1,
        rejectionReason: 1,
        error: 1,
        note: 1,
        refundReference: 1,
        formSlug: 1,
        formVersion: 1,
        formTitle: 1,
        formFields: 1,
        formUploads: 1,
        result: 1,
        requestType: 1,
        bulk: 1,
        trackingIdHash: 1,
        fileReference: 1,
        slipFee: 1,
        slipFeeChargedAt: 1,
        createdAt: 1,
        updatedAt: 1,
      };
      const request = await db
        .collection("service_requests")
        .findOne({ _id: requestId }, { projection });
      if (!request) {
        throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
      }

      const auditEntries = await db
        .collection("audit_logs")
        .find({ resourceType: "service_request", resourceId: requestId })
        .sort({ createdAt: 1, _id: 1 })
        .toArray();
      const usersById = await loadUsersById(db, [
        request.userId,
        request.claimedBy,
        ...auditEntries.map((entry) => entry.actorId),
      ]);
      const pendingTooLongCutoff = new Date(
        Date.now() - (config.pendingAlertHours ?? 24) * 60 * 60 * 1000,
      );

      res.status(200).json({
        success: true,
        request: serializeAdminRequest(
          request,
          usersById,
          pendingTooLongCutoff,
        ),
        timeline: auditEntries.map((entry) => {
          const actorId = toObjectIdString(entry.actorId);
          const actor = usersById.get(actorId);
          return {
            action: entry.action,
            actor: {
              id: actorId,
              name: actor?.name || null,
              role: entry.actorRole || actor?.role || null,
            },
            time: entry.createdAt,
            reason:
              entry.metadata?.reason ||
              entry.metadata?.rejectionReason ||
              entry.metadata?.note ||
              null,
          };
        }),
      });
    }),
  );

  // ---- Create staff or admin account ----

  router.post(
    "/users",
    validateBody(createAdminUserSchema),
    asyncHandler(async (req, res) => {
      const { email, password, name, phone, role, status } = req.body;

      const existing = await findUserByEmail(db, email);
      if (existing) {
        throw conflict("EMAIL_TAKEN", "An account with this email already exists.");
      }

      const user = await createUser({
        db,
        client,
        email,
        name,
        password,
        phone,
        role,
        status,
        bcryptRounds: config.bcryptRounds,
      });

      await auditAdmin({
        db,
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "admin.user.created",
        targetUserId: user._id,
        before: null,
        after: {
          id: user._id.toString(),
          email: user.email,
          name: user.name,
          role: user.role,
          status: user.status,
        },
      });

      res.status(201).json({ success: true, user: serializeUser(user) });
    }),
  );

  // ---- List and search users ----

  router.get(
    "/users",
    asyncHandler(async (req, res) => {
      const parsed = listUsersSchema.safeParse({
        limit: req.query.limit,
        search: req.query.search,
        role: req.query.role,
        status: req.query.status,
      });
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid query parameters.");
      }

      const { limit, search, role, status } = parsed.data;
      const filter = {};

      if (search) {
        const regex = new RegExp(
          String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          "i",
        );
        filter.$or = [
          { email: { $regex: regex } },
          { name: { $regex: regex } },
        ];
      }
      if (role) filter.role = role;
      if (status) filter.status = status;

      const docs = await db
        .collection("users")
        .find(filter)
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray();

      res.status(200).json({
        success: true,
        users: docs.map(serializeUser),
        count: docs.length,
      });
    }),
  );

  // ---- Get a single user ----

  router.get(
    "/users/:id",
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.params.id);
      if (!userId) {
        throw badRequest("INVALID_USER_ID", "Invalid user ID.");
      }

      const user = await db.collection("users").findOne({ _id: userId });
      if (!user) {
        throw notFound("USER_NOT_FOUND", "User not found.");
      }

      res.status(200).json({ success: true, user: serializeUser(user) });
    }),
  );

  router.post(
    "/users/:id/sync-payments",
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.params.id);
      if (!userId) {
        throw badRequest("INVALID_USER_ID", "Invalid user ID.");
      }
      const user = await db.collection("users").findOne({ _id: userId });
      if (!user) {
        throw notFound("USER_NOT_FOUND", "User not found.");
      }
      const account = await db.collection("wallet_accounts").findOne({ userId });
      if (!account) {
        throw notFound(
          "WALLET_ACCOUNT_NOT_FOUND",
          "This user has no reserved wallet account.",
        );
      }
      if (!monnifyClient?.configured) {
        throw new AppError(
          503,
          "MONNIFY_NOT_CONFIGURED",
          "Payment sync is not configured.",
        );
      }

      const result = await syncReservedAccountTransactions({
        db,
        client,
        config,
        monnifyClient,
        account,
        actorId: req.user.id,
        actorRole: req.user.role,
        source: "admin_sync",
      });
      res.status(200).json({ success: true, ...result });
    }),
  );

  // ---- Suspend or reactivate ----

  router.post(
    "/users/:id/status",
    validateBody(changeStatusSchema),
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.params.id);
      if (!userId) {
        throw badRequest("INVALID_USER_ID", "Invalid user ID.");
      }

      const { status } = req.body;

      const user = await db.collection("users").findOne({ _id: userId });
      if (!user) {
        throw notFound("USER_NOT_FOUND", "User not found.");
      }

      if (status === "suspended" && user.role === "admin") {
        const adminCount = await countAdmins(db);
        if (adminCount <= 1) {
          throw forbidden(
            "CANNOT_SUSPEND_LAST_ADMIN",
            "Cannot suspend the last admin account.",
          );
        }
      }

      const before = { status: user.status };
      await updateUserStatus(db, userId, status);
      const after = { status };

      await auditAdmin({
        db,
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "admin.user.status_changed",
        targetUserId: userId,
        before,
        after,
      });

      const updated = await db.collection("users").findOne({ _id: userId });
      res.status(200).json({
        success: true,
        user: serializeUser(updated),
      });
    }),
  );

  // ---- Change role ----

  router.post(
    "/users/:id/role",
    validateBody(changeRoleSchema),
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.params.id);
      if (!userId) {
        throw badRequest("INVALID_USER_ID", "Invalid user ID.");
      }

      const { role } = req.body;

      const user = await db.collection("users").findOne({ _id: userId });
      if (!user) {
        throw notFound("USER_NOT_FOUND", "User not found.");
      }

      if (user.role === "admin" && role !== "admin") {
        const adminCount = await countAdmins(db);
        if (adminCount <= 1) {
          throw forbidden(
            "CANNOT_DEMOTE_LAST_ADMIN",
            "Cannot demote the last admin account.",
          );
        }
      }

      const before = { role: user.role };
      await db.collection("users").updateOne(
        { _id: userId },
        { $set: { role, updatedAt: new Date() } },
      );
      const after = { role };

      await auditAdmin({
        db,
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "admin.user.role_changed",
        targetUserId: userId,
        before,
        after,
      });

      const updated = await db.collection("users").findOne({ _id: userId });
      res.status(200).json({
        success: true,
        user: serializeUser(updated),
      });
    }),
  );

  // ---- Reset a user's password ----

  router.post(
    "/users/:id/password",
    validateBody(resetPasswordSchema),
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.params.id);
      if (!userId) {
        throw badRequest("INVALID_USER_ID", "Invalid user ID.");
      }

      const { password } = req.body;

      const user = await db.collection("users").findOne({ _id: userId });
      if (!user) {
        throw notFound("USER_NOT_FOUND", "User not found.");
      }

      const passwordErrors = validatePassword(password);
      if (passwordErrors.length > 0) {
        throw badRequest("WEAK_PASSWORD", passwordErrors.join(" "));
      }

      await resetUserPassword(db, userId, password, config.bcryptRounds);

      await db.collection("refresh_tokens").updateMany(
        { userId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );

      await auditAdmin({
        db,
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "admin.user.password_reset",
        targetUserId: userId,
        before: null,
        after: null,
      });

      res.status(200).json({ success: true, message: "Password reset." });
    }),
  );

  // ---- Update a user's details, role, status, or password ----

  const updateUserHandler = asyncHandler(async (req, res) => {
    const userId = toObjectId(req.params.id);
    if (!userId) {
      throw badRequest("INVALID_USER_ID", "Invalid user ID.");
    }

    const existing = await db.collection("users").findOne({ _id: userId });
    if (!existing) {
      throw notFound("USER_NOT_FOUND", "User not found.");
    }

    const updates = req.body;
    const setFields = { updatedAt: new Date() };
    const before = {};
    const after = {};

    if (updates.name !== undefined && updates.name !== existing.name) {
      setFields.name = updates.name;
      before.name = existing.name;
      after.name = updates.name;
    }

    if (updates.email !== undefined) {
      const normalizedEmail = normalizeEmail(updates.email);
      if (normalizedEmail !== existing.emailNormalized) {
        const duplicate = await db.collection("users").findOne({
          emailNormalized: normalizedEmail,
          _id: { $ne: userId },
        });
        if (duplicate) {
          throw conflict(
            "EMAIL_TAKEN",
            "An account with this email already exists.",
          );
        }
        setFields.email = updates.email.trim();
        setFields.emailNormalized = normalizedEmail;
        before.email = existing.email;
        after.email = setFields.email;
      }
    }

    if (updates.phone !== undefined) {
      const nextPhone =
        typeof updates.phone === "string" && updates.phone.trim()
          ? updates.phone.trim()
          : null;
      if (nextPhone !== (existing.phone || null)) {
        setFields.phone = nextPhone;
        before.phone = existing.phone || null;
        after.phone = nextPhone;
      }
    }

    if (updates.role !== undefined && updates.role !== existing.role) {
      if (existing.role === "admin" && updates.role !== "admin") {
        const adminCount = await countAdmins(db);
        if (adminCount <= 1) {
          throw forbidden(
            "CANNOT_DEMOTE_LAST_ADMIN",
            "Cannot demote the last admin account.",
          );
        }
      }
      setFields.role = updates.role;
      before.role = existing.role;
      after.role = updates.role;
    }

    if (updates.status !== undefined && updates.status !== existing.status) {
      if (updates.status === "suspended" && existing.role === "admin") {
        const adminCount = await countAdmins(db);
        if (adminCount <= 1) {
          throw forbidden(
            "CANNOT_SUSPEND_LAST_ADMIN",
            "Cannot suspend the last admin account.",
          );
        }
      }
      setFields.status = updates.status;
      before.status = existing.status;
      after.status = updates.status;
    }

    const passwordChanged = updates.password !== undefined;
    if (passwordChanged) {
      const passwordErrors = validatePassword(updates.password);
      if (passwordErrors.length > 0) {
        throw badRequest("WEAK_PASSWORD", passwordErrors.join(" "));
      }
    }

    if (Object.keys(setFields).length > 1) {
      try {
        await db
          .collection("users")
          .updateOne({ _id: userId }, { $set: setFields });
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw conflict(
            "EMAIL_TAKEN",
            "An account with this email already exists.",
          );
        }
        throw error;
      }
    }

    if (passwordChanged) {
      await resetUserPassword(db, userId, updates.password, config.bcryptRounds);
      await clearFailedLogins(db, userId);
      await db.collection("refresh_tokens").updateMany(
        { userId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
      await auditAdmin({
        db,
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "admin.user.password_reset",
        targetUserId: userId,
        before: null,
        after: null,
      });
    }

    if (Object.keys(after).length > 0) {
      await auditAdmin({
        db,
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "admin.user.updated",
        targetUserId: userId,
        before,
        after,
      });
    }

    const updated = await db.collection("users").findOne({ _id: userId });
    res.status(200).json({
      success: true,
      user: serializeUser(updated),
    });
  });

  router.patch(
    "/users/:id",
    validateBody(updateUserSchema),
    updateUserHandler,
  );
  router.put("/users/:id", validateBody(updateUserSchema), updateUserHandler);

  // ---- Delete a user ----

  router.delete(
    "/users/:id",
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.params.id);
      if (!userId) {
        throw badRequest("INVALID_USER_ID", "Invalid user ID.");
      }

      const user = await db.collection("users").findOne({ _id: userId });
      if (!user) {
        throw notFound("USER_NOT_FOUND", "User not found.");
      }

      if (user.role === "admin") {
        const adminCount = await countAdmins(db);
        if (adminCount <= 1) {
          throw forbidden(
            "CANNOT_DELETE_LAST_ADMIN",
            "Cannot delete the last admin account.",
          );
        }
      }

      if (String(req.user.id) === userId.toHexString()) {
        throw forbidden(
          "CANNOT_DELETE_SELF",
          "You cannot delete your own admin account.",
        );
      }

      const deletion = await db.collection("users").deleteOne({ _id: userId });
      if (deletion.deletedCount === 0) {
        throw notFound("USER_NOT_FOUND", "User not found.");
      }

      await Promise.all([
        db.collection("refresh_tokens").deleteMany({ userId }),
        db.collection("notifications").deleteMany({ userId }),
        db.collection("email_verification_tokens").deleteMany({ userId }),
        db.collection("password_reset_tokens").deleteMany({ userId }),
      ]);

      await auditAdmin({
        db,
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "admin.user.deleted",
        targetUserId: userId,
        before: {
          id: userId.toHexString(),
          email: user.email,
          name: user.name,
          role: user.role,
          status: user.status || "active",
          phone: user.phone || null,
        },
        after: null,
      });

      res.status(200).json({
        success: true,
        deleted: true,
        id: userId.toHexString(),
        user: serializeUser(user),
        message: "User deleted.",
      });
    }),
  );

  // ---- Adjust wallet with mandatory reason ----

  router.post(
    "/users/:id/wallet",
    validateBody(adjustWalletSchema),
    asyncHandler(async (req, res) => {
      const userId = toObjectId(req.params.id);
      if (!userId) {
        throw badRequest("INVALID_USER_ID", "Invalid user ID.");
      }

      const { amount, reason, type } = req.body;

      const user = await db.collection("users").findOne({ _id: userId });
      if (!user) {
        throw notFound("USER_NOT_FOUND", "User not found.");
      }

      const wallet = await getWallet(db, userId);
      const beforeBalance = wallet.balance;

      let result;
      if (type === "credit") {
        result = await creditWallet({
          db,
          userId,
          amount,
          currency: "NGN",
          idempotencyKey: `admin:${userId}:${Date.now()}`,
          reference: `ADMIN-CREDIT`,
          reason,
          metadata: { adminId: req.user.id, beforeBalance },
        });
      } else {
        if (wallet.balance < amount) {
          throw paymentRequired(
            "INSUFFICIENT_BALANCE",
            "Insufficient wallet balance.",
          );
        }
        result = await debitWallet({
          db,
          userId,
          amount,
          currency: "NGN",
          idempotencyKey: `admin:${userId}:${Date.now()}`,
          reference: `ADMIN-DEBIT`,
          reason,
          metadata: { adminId: req.user.id, beforeBalance },
        });
      }

      const afterWallet = await getWallet(db, userId);

      await auditAdmin({
        db,
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "admin.wallet.adjusted",
        targetUserId: userId,
        before: { balance: beforeBalance },
        after: { balance: afterWallet.balance, type, amount, reason },
      });

      res.status(200).json({
        success: true,
        wallet: afterWallet,
        transaction: result.transaction,
      });
    }),
  );

  // ---- Refund a service request ----

  router.post(
    "/service-requests/:id/refund",
    validateBody(refundRequestSchema),
    asyncHandler(async (req, res) => {
      const requestId = toObjectId(req.params.id);
      if (!requestId) {
        throw badRequest("INVALID_REQUEST_ID", "Invalid request ID.");
      }

      const { reason } = req.body;

      const request = await db
        .collection("service_requests")
        .findOne({ _id: requestId });
      if (!request) {
        throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
      }

      if (
        ["refunded", "rejected", "cancelled"].includes(request.status) &&
        request.refundReference
      ) {
        res.status(200).json({
          success: true,
          refundReference: request.refundReference,
          balanceAfter: request.balanceAfterRefund,
          idempotentReplay: true,
        });
        return;
      }
      if (request.status !== "completed") {
        throw conflict(
          "INVALID_REQUEST_TRANSITION",
          "Only completed requests can be refunded by an admin.",
        );
      }

      const alreadyRefundedAmount = Number(request.refundedAmount) || 0;
      const refundableAmount = Math.max(
        (Number(request.amount) || 0) - alreadyRefundedAmount,
        0,
      );
      if (refundableAmount <= 0) {
        throw conflict(
          "INVALID_REQUEST_TRANSITION",
          "This request has already been fully refunded.",
        );
      }

      const refund = await refundFailedRequest({
        db,
        client,
        logger,
        requestId,
        userId: request.userId,
        userRole: request.userRole || "user",
        service: {
          id: request.serviceId,
          name: request.serviceName,
        },
        amount: refundableAmount,
        currency: request.currency,
        allowedStatuses: ["completed"],
        reason,
        auditActorId: req.user.id,
        auditActorRole: req.user.role,
        auditAction: "admin.service_request.refunded",
      });

      if (refund.request?.status !== "refunded") {
        throw conflict(
          "INVALID_REQUEST_TRANSITION",
          "Only completed requests can be refunded by an admin.",
        );
      }

      if (refund.replay) {
        res.status(200).json({
          success: true,
          refundReference: refund.refundReference,
          balanceAfter: refund.balanceAfter,
          idempotentReplay: true,
        });
        return;
      }

      res.status(200).json({
        success: true,
        refundReference: refund.refundReference,
        balanceAfter: refund.balanceAfter,
      });
    }),
  );

  // ---- Bulk tracking-ID jobs (admin review, copy tracking ID, slip fee) ----

  router.get(
    "/bulk-jobs",
    asyncHandler(async (req, res) => {
      const parsed = adminBulkJobsQuerySchema.safeParse({
        service: req.query.service,
        serviceId: req.query.serviceId,
        status: req.query.status,
        search: req.query.search,
        page: req.query.page,
        limit: req.query.limit,
      });
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid query parameters.");
      }
      const { service, serviceId, status, search, page, limit } = parsed.data;
      const resolvedServiceId = serviceId || service;
      const clauses = [{ requestType: "bulk_job" }];
      if (resolvedServiceId) clauses.push({ serviceId: resolvedServiceId });
      const statsClauses = [...clauses];
      if (status) {
        if (status === "failed") {
          clauses.push({ status: { $in: [...BULK_FAILED_STATUSES] } });
        } else if (status === "processing") {
          clauses.push({ status: { $in: [...BULK_PROCESSING_STATUSES] } });
        } else {
          clauses.push({ status });
        }
      }
      if (search) {
        const trimmed = String(search).trim();
        const regex = new RegExp(escapeRegex(trimmed), "i");
        clauses.push({
          $or: [
            { inputHash: hashSensitiveValue(trimmed, config.identifierHashSecret) },
            { trackingIdHash: hashSensitiveValue(trimmed, config.identifierHashSecret) },
            { reference: regex },
            { providerReference: regex },
            { refundReference: regex },
          ],
        });
      }
      const filter =
        clauses.length === 1 ? clauses[0] : { $and: clauses };
      const statsFilter =
        statsClauses.length === 1 ? statsClauses[0] : { $and: statsClauses };

      const [total, docs, totalCount, pendingCount, inProgressCount, completedCount, failedCount] =
        await Promise.all([
          db.collection("service_requests").countDocuments(filter),
          db
            .collection("service_requests")
            .find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .toArray(),
          db.collection("service_requests").countDocuments(statsFilter),
          db.collection("service_requests").countDocuments({ ...statsFilter, status: "pending" }),
          db.collection("service_requests").countDocuments({ ...statsFilter, status: "processing" }),
          db.collection("service_requests").countDocuments({ ...statsFilter, status: "completed" }),
          db.collection("service_requests").countDocuments({
            ...statsFilter,
            status: { $in: [...BULK_FAILED_STATUSES] },
          }),
        ]);

      let currentSlipFee = 0;
      if (resolvedServiceId) {
        const entry = getBulkService(defaultCatalogue, resolvedServiceId);
        if (entry) currentSlipFee = await getSlipFeeForService(db, entry.service);
      }
      const usersById = await loadUsersById(
        db,
        docs.flatMap((doc) => [doc.userId, doc.claimedBy]),
      );

      res.status(200).json({
        success: true,
        jobs: docs.map((doc) => {
          const summary = serializeBulkJob(doc, { slipFee: currentSlipFee });
          const owner = usersById.get(toObjectIdString(doc.userId));
          const claimed = usersById.get(toObjectIdString(doc.claimedBy));
          return {
            ...summary,
            userId: toObjectIdString(doc.userId),
            userName: owner?.name || null,
            userEmail: owner?.email || null,
            claimedBy: toObjectIdString(doc.claimedBy),
            claimedByName: claimed?.name || null,
          };
        }),
        stats: {
          total: totalCount,
          pending: pendingCount,
          inProgress: inProgressCount,
          processing: pendingCount + inProgressCount,
          completed: completedCount,
          failed: failedCount,
        },
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      });
    }),
  );

  router.post(
    "/bulk-jobs/slip-fee",
    asyncHandler(async (req, res) => {
      const parsed = adminSlipFeeSchema.safeParse(req.body || {});
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid slip fee.");
      }
      const serviceId = parsed.data.serviceId || "nimc-nin-personalization";
      const fee = parsed.data.fee ?? parsed.data.slipFee;
      const entry = getBulkService(defaultCatalogue, serviceId);
      if (!entry) {
        throw notFound("SERVICE_NOT_FOUND", "Bulk service not found.");
      }
      const result = await setSlipFeeForService({
        db,
        serviceId,
        slipFee: fee,
        actorId: req.user.id,
        actorRole: req.user.role,
      });
      res.status(200).json({ success: true, ...result });
    }),
  );

  router.post(
    "/bulk-jobs/:id/copy-tracking-id",
    adminTrackingCopyLimiter,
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
      const entry = getBulkService(defaultCatalogue, job.serviceId);
      const inputKey = resolveBulkJobInputKey(job);
      const input = entry?.config.copySuccessful
        ? getMaskedBulkJobInput(job)
        : inputKey === "trackingId"
          ? decryptBulkJobTrackingId(job, config)
          : decryptBulkJobInput(job, config);
      await logAdminTrackingIdCopied({ db, actor: req.user, job });
      res.status(200).json({
        success: true,
        inputKey,
        input,
        ...(inputKey === "trackingId" ? { trackingId: input } : {}),
        job: serializeBulkJob(job, {
          slipFee: entry
            ? await getSlipFeeForService(db, entry.service)
            : undefined,
        }),
      });
    }),
  );

  router.post(
    "/bulk-jobs/:id/copy-result",
    adminResultCopyLimiter,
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
      const entry = getBulkService(defaultCatalogue, job.serviceId);
      if (!entry?.config.copySuccessful) {
        throw badRequest(
          "COPY_SUCCESSFUL_NOT_SUPPORTED",
          "Copy successful is not available for this service.",
        );
      }
      const result = await getBulkJobResultCopy({
        db,
        actor: req.user,
        job,
        bulkConfig: entry.config,
      });
      res.status(200).json({ success: true, ...result });
    }),
  );

  const handleAdminInputAccess = (accessType) =>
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
      const { inputKey, input } = revealBulkJobInputValue({ job, config });
      await logBulkJobInputAccess({
        db,
        actor: req.user,
        job,
        action:
          accessType === "copy"
            ? "admin.bulk_job.input_copied"
            : "admin.bulk_job.input_revealed",
        accessType,
      });
      const entry = getBulkService(defaultCatalogue, job.serviceId);
      res.status(200).json({
        success: true,
        jobId: toObjectIdString(job._id),
        inputKey,
        input,
        inputs: { [inputKey]: input },
        ...(inputKey === "trackingId" ? { trackingId: input } : {}),
        job: serializeBulkJob(job, {
          slipFee: entry
            ? await getSlipFeeForService(db, entry.service)
            : undefined,
        }),
      });
    });

  const adminRevealInputHandler = handleAdminInputAccess("reveal");
  const adminCopyInputHandler = handleAdminInputAccess("copy");
  router.post(
    "/bulk-jobs/:id/reveal-input",
    adminInputAccessLimiter,
    adminRevealInputHandler,
  );
  router.get(
    "/bulk-jobs/:id/reveal-input",
    adminInputAccessLimiter,
    adminRevealInputHandler,
  );
  router.post(
    "/bulk-jobs/:id/copy-input",
    adminInputAccessLimiter,
    adminCopyInputHandler,
  );
  router.get(
    "/bulk-jobs/:id/copy-input",
    adminInputAccessLimiter,
    adminCopyInputHandler,
  );

  // ---- PIN stock management ----

  router.get(
    "/pin-stock",
    asyncHandler(async (req, res) => {
      const parsed = pinStockListQuerySchema.safeParse({
        serviceId: req.query.serviceId,
        status: req.query.status,
        batch: req.query.batch,
        page: req.query.page,
        limit: req.query.limit,
      });
      if (!parsed.success) {
        throw badRequest("VALIDATION_ERROR", "Invalid query parameters.");
      }
      const result = await listPinStock({
        db,
        config,
        serviceId: parsed.data.serviceId || undefined,
        status: parsed.data.status || undefined,
        batch: parsed.data.batch || undefined,
        page: parsed.data.page,
        limit: parsed.data.limit,
      });
      res.status(200).json({ success: true, ...result });
    }),
  );

  router.get(
    "/pin-stock/counts",
    asyncHandler(async (req, res) => {
      const result = await listPinStock({ db, config, page: 1, limit: 1 });
      res.status(200).json({
        success: true,
        counts: result.counts,
        lowStockThreshold: result.lowStockThreshold,
      });
    }),
  );

  router.get(
    "/pin-stock/csv/preview",
    asyncHandler(async (req, res) => {
      const input = extractPinStockCsvInput(req);
      const preview = await previewPinStockCsv({ db, config, ...input });
      res.status(200).json({ success: true, ...preview });
    }),
  );

  router.post(
    "/pin-stock/csv/preview",
    pinStockCsvUpload.any(),
    asyncHandler(async (req, res) => {
      const input = extractPinStockCsvInput(req);
      const preview = await previewPinStockCsv({ db, config, ...input });
      res.status(200).json({ success: true, ...preview });
    }),
  );

  const pinStockCsvImportHandler = asyncHandler(async (req, res) => {
    const input = extractPinStockCsvInput(req);
    const result = await importPinStockCsv({
      db,
      config,
      actor: req.user,
      ...input,
    });
    res.status(201).json({ success: true, ...result });
  });

  router.post(
    "/pin-stock/csv/import",
    pinStockCsvUpload.any(),
    pinStockCsvImportHandler,
  );
  router.post(
    "/pin-stock/import",
    pinStockCsvUpload.any(),
    pinStockCsvImportHandler,
  );

  router.post(
    "/pin-stock",
    validateBody(pinStockAddSchema),
    asyncHandler(async (req, res) => {
      const serviceId = req.body.serviceId || req.body.service;
      if (!serviceId) {
        throw badRequest("VALIDATION_ERROR", "Service is required.");
      }
      const item = await addSinglePinStockItem({
        db,
        config,
        actor: req.user,
        serviceId,
        pin: req.body.pin ?? req.body.token,
        serial: req.body.serial,
        batch: req.body.batch,
        costPrice: req.body.costPrice,
      });
      res.status(201).json({ success: true, item });
    }),
  );

  router.post(
    "/pin-stock/:id/disable",
    asyncHandler(async (req, res) => {
      const item = await disablePinStockItem({
        db,
        config,
        actor: req.user,
        itemId: req.params.id,
      });
      res.status(200).json({ success: true, item });
    }),
  );

  router.post(
    "/pin-stock/:id/replace",
    validateBody(pinStockReasonSchema),
    asyncHandler(async (req, res) => {
      const result = await replaceFaultyPinStockItem({
        db,
        client,
        config,
        actor: req.user,
        itemId: req.params.id,
        reason: req.body.reason,
      });
      res.status(200).json({ success: true, ...result });
    }),
  );

  router.post(
    "/pin-stock/:id/refund",
    validateBody(pinStockReasonSchema),
    asyncHandler(async (req, res) => {
      const result = await refundFaultyPinStockItem({
        db,
        client,
        config,
        logger,
        actor: req.user,
        itemId: req.params.id,
        reason: req.body.reason,
      });
      res.status(200).json({
        success: true,
        requestId: result.requestId,
        refundReference: result.refundReference,
        balanceAfter: result.balanceAfter,
        item: result.item,
        idempotentReplay: Boolean(result.replay),
      });
    }),
  );

  // ---- Set service price, enabled flag, and bulk slip fee ----

  router.post(
    "/services/:serviceId",
    validateBody(servicePriceSchema),
    asyncHandler(async (req, res) => {
      const { serviceId } = req.params;
      const { price, enabled, slipFee } = req.body;

      const service = defaultCatalogue.getServiceById(serviceId);
      if (!service) {
        throw notFound("SERVICE_NOT_FOUND", "Service not found.");
      }

      const before = {
        price: service.price,
        enabled: service.enabled,
        ...(service.bulk ? { slipFee: await getSlipFeeForService(db, service) } : {}),
      };

      service.price = price;
      if (enabled !== undefined) {
        service.enabled = enabled;
      }
      if (slipFee !== undefined && service.bulk) {
        await setSlipFeeForService({
          db,
          serviceId,
          slipFee,
          actorId: req.user.id,
          actorRole: req.user.role,
        });
      }
      const after = {
        price: service.price,
        enabled: service.enabled,
        ...(service.bulk ? { slipFee: await getSlipFeeForService(db, service) } : {}),
      };

      await auditAdmin({
        db,
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "admin.service.updated",
        targetUserId: null,
        before,
        after,
        metadata: { serviceId },
      });

      res.status(200).json({
        success: true,
        service: {
          id: service.id,
          name: service.name,
          price: service.price,
          enabled: service.enabled,
          ...(service.bulk ? { slipFee: after.slipFee } : {}),
        },
      });
    }),
  );

  return router;
};
