import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";

import {
  unauthorized,
} from "../utils/errors.js";
import { toObjectId } from "../utils/ids.js";

const ACCESS_TYPE = "access";
const REFRESH_TYPE = "refresh";

const hashToken = (token) =>
  crypto.createHash("sha256").update(String(token)).digest("hex");

export const logSecurityEvent = async (db, entry) => {
  await db.collection("security_events").insertOne({
    actorId: entry.actorId ? toObjectId(entry.actorId) : null,
    action: String(entry.action || "unknown"),
    reason: entry.reason || null,
    familyId: entry.familyId || null,
    ip: entry.ip || null,
    userAgent: entry.userAgent || null,
    createdAt: new Date(),
  });
};

const signAccessToken = (user, config) =>
  jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      type: ACCESS_TYPE,
    },
    config.jwt.accessSecret,
    {
      algorithm: "HS256",
      expiresIn: config.jwt.accessTtl,
    },
  );

const signRefreshToken = (user, jti, config) =>
  jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      type: REFRESH_TYPE,
      jti,
    },
    config.jwt.refreshSecret,
    {
      algorithm: "HS256",
      expiresIn: config.jwt.refreshTtl,
    },
  );

export const issueTokenPair = async ({
  db,
  config,
  user,
  familyId,
  parentJti,
}) => {
  const jti = crypto.randomUUID();
  const accessToken = signAccessToken(user, config);
  const refreshToken = signRefreshToken(user, jti, config);
  const decoded = jwt.decode(refreshToken);
  const now = new Date();

  await db.collection("refresh_tokens").insertOne({
    _id: new ObjectId(),
    jti,
    userId: user._id,
    familyId: familyId || crypto.randomUUID(),
    parentJti: parentJti || null,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(decoded.exp * 1000),
    revokedAt: null,
    createdAt: now,
  });

  return {
    tokenType: "Bearer",
    accessToken,
    refreshToken,
    expiresIn: config.jwt.accessTtl,
    familyId,
  };
};

export const revokeFamily = async (db, userId, familyId) => {
  await db
    .collection("refresh_tokens")
    .updateMany(
      { userId, familyId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
};

export const verifyAccessToken = (token, config) => {
  let payload;
  try {
    payload = jwt.verify(token, config.jwt.accessSecret, {
      algorithms: ["HS256"],
    });
  } catch {
    throw unauthorized("INVALID_TOKEN", "Invalid or expired access token.");
  }

  if (payload?.type !== ACCESS_TYPE || !payload.sub) {
    throw unauthorized("INVALID_TOKEN", "Invalid or expired access token.");
  }
  return payload;
};

const verifyRefreshToken = (token, config) => {
  let payload;
  try {
    payload = jwt.verify(token, config.jwt.refreshSecret, {
      algorithms: ["HS256"],
    });
  } catch {
    throw unauthorized("INVALID_REFRESH_TOKEN", "Invalid or expired refresh token.");
  }

  if (payload?.type !== REFRESH_TYPE || !payload.jti || !payload.sub) {
    throw unauthorized("INVALID_REFRESH_TOKEN", "Invalid or expired refresh token.");
  }
  return payload;
};

export const rotateRefreshToken = async ({ db, config, refreshToken }) => {
  const payload = verifyRefreshToken(refreshToken, config);
  const now = new Date();
  const record = await db.collection("refresh_tokens").findOne({
    jti: payload.jti,
  });

  // Reuse detection: if the token was already revoked, revoke the whole family.
  if (record && record.revokedAt) {
    const familyId = record.familyId;
    const userId = record.userId;
    await revokeFamily(db, userId, familyId);
    await logSecurityEvent(db, {
      userId: userId.toString(),
      action: "refresh_token_reuse_detected",
      familyId,
      reason: "Revoked refresh token presented again — entire family revoked.",
    });
    throw unauthorized(
      "INVALID_REFRESH_TOKEN",
      "Invalid or expired refresh token.",
    );
  }

  if (
    !record ||
    record.userId.toString() !== String(payload.sub) ||
    record.tokenHash !== hashToken(refreshToken) ||
    record.expiresAt.getTime() <= now.getTime()
  ) {
    throw unauthorized(
      "INVALID_REFRESH_TOKEN",
      "Invalid or expired refresh token.",
    );
  }

  const userId = toObjectId(payload.sub);
  if (!userId) {
    throw unauthorized("INVALID_REFRESH_TOKEN", "Invalid or expired refresh token.");
  }

  const user = await db.collection("users").findOne({ _id: userId });
  if (!user) {
    throw unauthorized("INVALID_REFRESH_TOKEN", "Invalid or expired refresh token.");
  }

  const revoked = await db.collection("refresh_tokens").findOneAndUpdate(
    { jti: payload.jti, revokedAt: null },
    { $set: { revokedAt: now } },
    { returnDocument: "after" },
  );

  if (!revoked) {
    throw unauthorized(
      "INVALID_REFRESH_TOKEN",
      "Invalid or expired refresh token.",
    );
  }

  const pair = await issueTokenPair({
    db,
    config,
    user,
    familyId: revoked.familyId || crypto.randomUUID(),
    parentJti: payload.jti,
  });
  return { ...pair, user };
};

export const revokeRefreshToken = async ({
  db,
  config,
  refreshToken,
  userId,
}) => {
  const payload = verifyRefreshToken(refreshToken, config);
  if (userId && String(payload.sub) !== String(userId)) {
    throw unauthorized("INVALID_REFRESH_TOKEN", "Invalid or expired refresh token.");
  }
  await db
    .collection("refresh_tokens")
    .updateOne(
      { jti: payload.jti, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
};

