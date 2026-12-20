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
} from "../services/users.js";
import {
  issueTokenPair,
  revokeRefreshToken,
  rotateRefreshToken,
} from "../services/tokens.js";
import { logAudit } from "../services/audit.js";
import { unauthorized } from "../utils/errors.js";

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

const nameSchema = z
  .string()
  .trim()
  .min(2, "Name must be at least 2 characters.")
  .max(80, "Name must be at most 80 characters.");

const registerSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    name: nameSchema,
  })
  .strict();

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

const createUserSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    name: nameSchema,
    role: z.enum(["user", "staff", "admin"]),
  })
  .strict();

const authPayload = (user, tokens) => ({
  success: true,
  user: sanitizeUser(user),
  tokenType: tokens.tokenType,
  accessToken: tokens.accessToken,
  refreshToken: tokens.refreshToken,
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
      const user = await createUser({
        db,
        client,
        email: req.body.email,
        name: req.body.name,
        password: req.body.password,
        role: "user",
        bcryptRounds: config.bcryptRounds,
      });
      const tokens = await issueTokenPair({ db, config, user });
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
      const valid = await verifyPassword(user, req.body.password);
      if (!valid) {
        throw unauthorized("INVALID_CREDENTIALS", "Invalid email or password.");
      }
      const tokens = await issueTokenPair({ db, config, user });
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
    validateBody(refreshSchema),
    asyncHandler(async (req, res) => {
      const rotated = await rotateRefreshToken({
        db,
        config,
        refreshToken: req.body.refreshToken,
      });
      res.status(200).json(authPayload(rotated.user, rotated));
    }),
  );

  router.post(
    "/logout",
    authenticate,
    validateBody(refreshSchema),
    asyncHandler(async (req, res) => {
      await revokeRefreshToken({
        db,
        config,
        refreshToken: req.body.refreshToken,
        userId: req.user.id,
      });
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

  return router;
};
