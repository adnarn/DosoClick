import { Router } from "express";
import { z } from "zod";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate, requireRole } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  paymentRequired,
} from "../utils/errors.js";
import {
  createUser,
  findUserByEmail,
  updateUserStatus,
  clearFailedLogins,
  validatePassword,
} from "../services/users.js";
import { creditWallet, debitWallet, getWallet } from "../services/ledger.js";
import { logAudit } from "../services/audit.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";
import { defaultCatalogue } from "../config/catalogue.js";
import { refundFailedRequest } from "../services/serviceRequests.js";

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
  })
  .strict();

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
  const { db, client, config, logger } = deps;
  const authenticate = createAuthenticate({ db, config });
  const router = Router();

  router.use(authenticate);
  router.use(requireRole("admin"));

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

      const bcrypt = await import("bcryptjs");
      const passwordHash = await bcrypt.hash(password, config.bcryptRounds);

      await db.collection("users").updateOne(
        { _id: userId },
        {
          $set: {
            passwordHash,
            failedLoginCount: 0,
            lockedUntil: null,
            updatedAt: new Date(),
          },
        },
      );

      await clearFailedLogins(db, userId);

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

      if (request.status === "refunded") {
        throw badRequest("ALREADY_REFUNDED", "This request has already been refunded.");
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
        amount: request.amount,
        currency: request.currency,
      });

      await auditAdmin({
        db,
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "admin.service_request.refunded",
        targetUserId: request.userId,
        before: { status: request.status, amount: request.amount },
        after: {
          status: "refunded",
          refundReference: refund.refundReference,
          reason,
        },
      });

      res.status(200).json({
        success: true,
        refundReference: refund.refundReference,
        balanceAfter: refund.balanceAfter,
      });
    }),
  );

  // ---- Set service price and enabled flag ----

  router.post(
    "/services/:serviceId",
    validateBody(servicePriceSchema),
    asyncHandler(async (req, res) => {
      const { serviceId } = req.params;
      const { price, enabled } = req.body;

      const service = defaultCatalogue.getServiceById(serviceId);
      if (!service) {
        throw notFound("SERVICE_NOT_FOUND", "Service not found.");
      }

      const before = { price: service.price, enabled: service.enabled };

      service.price = price;
      if (enabled !== undefined) {
        service.enabled = enabled;
      }
      const after = { price: service.price, enabled: service.enabled };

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
        },
      });
    }),
  );

  return router;
};
