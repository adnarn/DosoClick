import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";

import { asyncHandler } from "../middleware/asyncHandler.js";
import { createAuthenticate, requireRole } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import {
  createUser,
  findUserByEmail,
  sanitizeUser,
  verifyPassword,
  validatePassword,
  recordFailedLogin,
  clearFailedLogins,
  isAccountLocked,
  verifyEmail,
} from "../services/users.js";
import {
  issueTokenPair,
  revokeRefreshToken,
  rotateRefreshToken,
} from "../services/tokens.js";
import {
  createEmailVerificationToken,
  consumeEmailVerificationToken,
  createPasswordResetToken,
  consumePasswordResetToken,
  resetUserPassword,
} from "../services/emailVerification.js";
import { logAudit } from "../services/audit.js";
import { createEmailAdapter } from "../email/adapter.js";
import { badRequest, notFound, unauthorized } from "../utils/errors.js";

const emailSchema = z
  .string()
  .trim()
  .min(1, "Email is required.")
  .max(254, "Email is too long.")
  .email("Enter a valid email address.");

const passwordSchema = z
  .string()
  .min(1, "Password is required.")
  .max(128, "Password must be at most 128 characters.");

const nameSchema = z
  .string()
  .trim()
  .min(2, "Name must be at least 2 characters.")
  .max(80, "Name must be at most 80 characters.");

const phoneSchema = z
  .string()
  .trim()
  .min(1, "Phone number is required.")
  .max(20, "Phone number is too long.");

const registerSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    name: nameSchema,
    phone: phoneSchema.optional(),
  })
  .passthrough();

const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, "Password is required.").max(128),
  })
  .strict();

const refreshSchema = z
  .object({
    refreshToken: z.string().min(10, "Refresh token is required."),
  })
  .strict();

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required."),
    newPassword: passwordSchema,
  })
  .strict();

const forgotPasswordSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

const verifyEmailSchema = z
  .object({
    token: z.string().min(1, "Token is required."),
  })
  .strict();

const createUserSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    name: nameSchema,
    phone: phoneSchema.optional(),
    role: z.enum(["user", "staff", "admin"]),
  })
  .strict();

const isSecure = process.env.NODE_ENV === "production";

const cookieOptions = {
  httpOnly: true,
  secure: isSecure,
  sameSite: "lax",
  path: "/",
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
};

const setRefreshCookie = (res, token) => {
  res.cookie("refreshToken", token, cookieOptions);
};

const clearRefreshCookie = (res) => {
  res.clearCookie("refreshToken", { path: "/" });
};

const authPayload = (user, tokens) => ({
  success: true,
  user: sanitizeUser(user),
  tokenType: tokens.tokenType,
  accessToken: tokens.accessToken,
  expiresIn: tokens.expiresIn,
});

export const createAuthRouter = (deps) => {
  const { db, client, config, logger } = deps;
  const authenticate = createAuthenticate({ db, config });
  const router = Router();

  router.post(
    "/register",
    validateBody(registerSchema),
    asyncHandler(async (req, res) => {
      // Always create as role "user"; ignore any role/status/balance fields
      const { role: _role, status: _status, balance: _balance, ...cleanBody } =
        req.body;

      const passwordErrors = validatePassword(cleanBody.password);
      if (passwordErrors.length > 0) {
        throw badRequest("WEAK_PASSWORD", passwordErrors.join(" "));
      }

      const user = await createUser({
        db,
        client,
        email: cleanBody.email,
        name: cleanBody.name,
        password: cleanBody.password,
        phone: cleanBody.phone,
        role: "user",
        bcryptRounds: config.bcryptRounds,
      });
      const tokens = await issueTokenPair({ db, config, user });
      setRefreshCookie(res, tokens.refreshToken);
      await logAudit(db, {
        actorId: user._id,
        actorRole: user.role,
        action: "auth.registered",
      });
      logger.info("User registered", { userId: user._id.toString() });
      res.status(201).json(authPayload(user, tokens));
    }),
  );

  router.post(
    "/login",
    validateBody(loginSchema),
    asyncHandler(async (req, res) => {
      const user = await findUserByEmail(db, req.body.email);

      if (!user || isAccountLocked(user)) {
        // Generic response to prevent user enumeration; also consume time
        // on locked/suspended accounts by still comparing a dummy hash.
        if (!user) {
          await bcrypt.compare(req.body.password, "$2b$12$dummy.hash.for.enumeration.protection");
        }
        throw unauthorized(
          "INVALID_CREDENTIALS",
          "Invalid email or password.",
        );
      }

      if (user.status === "suspended") {
        throw unauthorized(
          "ACCOUNT_SUSPENDED",
          "Invalid email or password.",
        );
      }

      const valid = await verifyPassword(user, req.body.password);
      if (!valid) {
        await recordFailedLogin(db, user._id);
        throw unauthorized("INVALID_CREDENTIALS", "Invalid email or password.");
      }

      await clearFailedLogins(db, user._id);
      const tokens = await issueTokenPair({ db, config, user });
      setRefreshCookie(res, tokens.refreshToken);
      await logAudit(db, {
        actorId: user._id,
        actorRole: user.role,
        action: "auth.login",
      });
      res.status(200).json(authPayload(user, tokens));
    }),
  );

  router.post(
    "/refresh",
    asyncHandler(async (req, res) => {
      const origin = req.headers.origin;
      const allowed = config.corsOrigins.includes(origin);
      const xRequestedWith = req.headers["x-requested-with"];
      if (!allowed || !xRequestedWith || xRequestedWith !== "XMLHttpRequest") {
        throw unauthorized("INVALID_CSRF", "CSRF check failed.");
      }
      const refreshToken = req.cookies?.refreshToken;
      if (!refreshToken) {
        throw unauthorized("INVALID_REFRESH_TOKEN", "Invalid or expired refresh token.");
      }
      const rotated = await rotateRefreshToken({
        db,
        config,
        refreshToken,
      });
      setRefreshCookie(res, rotated.refreshToken);
      res.status(200).json(authPayload(rotated.user, rotated));
    }),
  );

  router.post(
    "/logout",
    authenticate,
    asyncHandler(async (req, res) => {
      const origin = req.headers.origin;
      const allowed = config.corsOrigins.includes(origin);
      const xRequestedWith = req.headers["x-requested-with"];
      if (!allowed || !xRequestedWith || xRequestedWith !== "XMLHttpRequest") {
        throw unauthorized("INVALID_CSRF", "CSRF check failed.");
      }
      const refreshToken = req.cookies?.refreshToken;
      if (refreshToken) {
        try {
          await revokeRefreshToken({
            db,
            config,
            refreshToken,
            userId: req.user.id,
          });
        } catch {
          // Ignore revocation errors during logout.
        }
      }
      clearRefreshCookie(res);
      await logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "auth.logout",
      });
      res.status(200).json({ success: true });
    }),
  );

  router.get(
    "/me",
    authenticate,
    asyncHandler(async (req, res) => {
      res.status(200).json({ success: true, user: req.user });
    }),
  );

  router.post(
    "/change-password",
    authenticate,
    validateBody(changePasswordSchema),
    asyncHandler(async (req, res) => {
      const user = await findUserByEmail(db, req.user.email);
      if (!user) {
        throw unauthorized("USER_NOT_FOUND", "User not found.");
      }

      const bcrypt = await import("bcryptjs");
      const valid = await bcrypt.compare(
        req.body.currentPassword,
        user.passwordHash,
      );
      if (!valid) {
        throw unauthorized("INVALID_PASSWORD", "Current password is incorrect.");
      }

      const passwordErrors = validatePassword(req.body.newPassword);
      if (passwordErrors.length > 0) {
        throw badRequest("WEAK_PASSWORD", passwordErrors.join(" "));
      }

      const passwordHash = await bcrypt.hash(
        req.body.newPassword,
        config.bcryptRounds,
      );

      await db.collection("users").updateOne(
        { _id: user._id },
        {
          $set: {
            passwordHash,
            failedLoginCount: 0,
            lockedUntil: null,
            updatedAt: new Date(),
          },
        },
      );

      await clearFailedLogins(db, user._id);

      // Revoke all refresh tokens so the user must re-authenticate.
      await db
        .collection("refresh_tokens")
        .updateMany(
          { userId: user._id, revokedAt: null },
          { $set: { revokedAt: new Date() } },
        );

      await logAudit(db, {
        actorId: user._id,
        actorRole: user.role,
        action: "auth.password_changed",
        resourceType: "user",
        resourceId: user._id,
      });

      res.status(200).json({ success: true, message: "Password changed." });
    }),
  );

  router.post(
    "/users",
    authenticate,
    requireRole("admin"),
    validateBody(createUserSchema),
    asyncHandler(async (req, res) => {
      const user = await createUser({
        db,
        client,
        email: req.body.email,
        name: req.body.name,
        password: req.body.password,
        phone: req.body.phone,
        role: req.body.role,
        bcryptRounds: config.bcryptRounds,
      });
      await logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: "user.created",
        resourceType: "user",
        resourceId: user._id,
        metadata: { role: user.role },
      });
      res.status(201).json({ success: true, user: sanitizeUser(user) });
    }),
  );

  // ---- Email verification ----

  router.post(
    "/verify-email",
    validateBody(verifyEmailSchema),
    asyncHandler(async (req, res) => {
      const { token } = req.body;
      const record = await consumeEmailVerificationToken({ db, token });

      await verifyEmail(db, record.userId);

      await logAudit(db, {
        actorId: record.userId,
        actorRole: record.email ? "user" : null,
        action: "auth.email_verified",
        resourceType: "user",
        resourceId: record.userId,
      });

      res.status(200).json({ success: true, message: "Email verified." });
    }),
  );

  router.post(
    "/resend-verification",
    authenticate,
    asyncHandler(async (req, res) => {
      const user = await findUserByEmail(db, req.user.email);
      if (!user) {
        throw notFound("USER_NOT_FOUND", "User not found.");
      }
      if (user.emailVerified) {
        throw badRequest("EMAIL_ALREADY_VERIFIED", "Email is already verified.");
      }

      const emailAdapter = createEmailAdapter({
        mode: process.env.EMAIL_MODE || "console",
      });

      const token = await createEmailVerificationToken({
        db,
        userId: user._id,
        email: user.email,
      });

      await emailAdapter.sendEmail({
        to: user.email,
        subject: "Verify your email",
        text: `Your verification code is: ${token}`,
      });

      await logAudit(db, {
        actorId: user._id,
        actorRole: user.role,
        action: "auth.verification_email_sent",
        resourceType: "user",
        resourceId: user._id,
      });

      res.status(200).json({ success: true, message: "Verification email sent." });
    }),
  );

  // ---- Forgot / reset password ----

  const resetPasswordSchema = z
    .object({
      token: z.string().min(1, "Token is required."),
      password: passwordSchema,
    })
    .strict();

  router.post(
    "/forgot-password",
    validateBody(forgotPasswordSchema),
    asyncHandler(async (req, res) => {
      const user = await findUserByEmail(db, req.body.email);
      // Always respond successfully to prevent email enumeration.
      if (!user) {
        return res.status(200).json({
          success: true,
          message: "If an account exists, a reset email has been sent.",
        });
      }

      if (user.status === "suspended") {
        return res.status(200).json({
          success: true,
          message: "If an account exists, a reset email has been sent.",
        });
      }

      const emailAdapter = createEmailAdapter({
        mode: process.env.EMAIL_MODE || "console",
      });

      const token = await createPasswordResetToken({
        db,
        userId: user._id,
        email: user.email,
      });

      await emailAdapter.sendEmail({
        to: user.email,
        subject: "Reset your password",
        text: `Your password reset code is: ${token}`,
      });

      await logAudit(db, {
        actorId: user._id,
        actorRole: user.role,
        action: "auth.password_reset_requested",
        resourceType: "user",
        resourceId: user._id,
      });

      res.status(200).json({
        success: true,
        message: "If an account exists, a reset email has been sent.",
      });
    }),
  );

  router.post(
    "/reset-password",
    validateBody(resetPasswordSchema),
    asyncHandler(async (req, res) => {
      const { token, password } = req.body;

      const record = await consumePasswordResetToken({ db, token });

      const user = await findUserByEmail(db, record.email);
      if (!user) {
        throw unauthorized("INVALID_TOKEN", "Invalid or expired reset token.");
      }

      const passwordErrors = validatePassword(password);
      if (passwordErrors.length > 0) {
        throw badRequest("WEAK_PASSWORD", passwordErrors.join(" "));
      }

      await resetUserPassword(db, user._id, password, config.bcryptRounds);

      // Revoke all existing refresh tokens for this user.
      await db
        .collection("refresh_tokens")
        .updateMany(
          { userId: user._id, revokedAt: null },
          { $set: { revokedAt: new Date() } },
        );

      await logAudit(db, {
        actorId: user._id,
        actorRole: user.role,
        action: "auth.password_reset",
        resourceType: "user",
        resourceId: user._id,
      });

      res.status(200).json({
        success: true,
        message: "Password reset successfully.",
      });
    }),
  );

  return router;
};
