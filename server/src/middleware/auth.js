import { toObjectId } from "../utils/ids.js";
import { forbidden, unauthorized } from "../utils/errors.js";
import { verifyAccessToken } from "../services/tokens.js";
import { asyncHandler } from "./asyncHandler.js";

export const createAuthenticate = ({ db, config }) =>
  asyncHandler(async (req, res, next) => {
    const header = req.headers.authorization || "";
    const [scheme, token] = String(header).split(" ");
    if (scheme !== "Bearer" || !token) {
      throw unauthorized("AUTH_REQUIRED", "Authentication required.");
    }

    const payload = verifyAccessToken(token, config);
    const userId = toObjectId(payload.sub);
    if (!userId) {
      throw unauthorized("INVALID_TOKEN", "Invalid or expired access token.");
    }

    const user = await db.collection("users").findOne({ _id: userId });
    if (!user) {
      throw unauthorized("INVALID_TOKEN", "Invalid or expired access token.");
    }

    req.user = {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status || "active",
      emailVerified: Boolean(user.emailVerified),
      phone: user.phone || null,
    };
    next();
  });

export const requireRole =
  (...roles) =>
  (req, res, next) => {
    if (!req.user) {
      return next(unauthorized("AUTH_REQUIRED", "Authentication required."));
    }
    if (!roles.includes(req.user.role)) {
      return next(
        forbidden(
          "FORBIDDEN",
          "You do not have permission to perform this action.",
        ),
      );
    }
    return next();
  };

/**
 * Require that the authenticated user owns the resource identified by
 * `userIdParam` (default "userId"), unless they have one of the allowed roles.
 */
export const requireOwnership =
  (userIdParam = "userId", allowedRoles = []) =>
  (req, res, next) => {
    if (!req.user) {
      return next(unauthorized("AUTH_REQUIRED", "Authentication required."));
    }

    const resourceUserId = req.params[userIdParam];
    const isOwner = resourceUserId && String(resourceUserId) === req.user.id;
    const isAllowedRole = allowedRoles.includes(req.user.role);

    if (isOwner || isAllowedRole) {
      return next();
    }

    return next(
      forbidden("FORBIDDEN", "You can only access your own resources."),
    );
  };

/**
 * Require that the authenticated user is either the owner of the resource or
 * has one of the given roles. Useful for staff/admin viewing any user's data.
 */
export const requireSelfOrRole = (...roles) =>
  (req, res, next) => {
    if (!req.user) {
      return next(unauthorized("AUTH_REQUIRED", "Authentication required."));
    }
    if (roles.includes(req.user.role)) {
      return next();
    }
    const resourceUserId = req.params.userId;
    if (resourceUserId && String(resourceUserId) === req.user.id) {
      return next();
    }
    return next(
      forbidden("FORBIDDEN", "You do not have permission to perform this action."),
    );
  };
