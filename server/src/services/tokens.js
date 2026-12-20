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

export const issueTokenPair = async ({ db, config, user }) => {
  const jti = crypto.randomUUID();
  const accessToken = signAccessToken(user, config);
  const refreshToken = signRefreshToken(user, jti, config);
  const decoded = jwt.decode(refreshToken);
  const now = new Date();

  await db.collection("refresh_tokens").insertOne({
    _id: new ObjectId(),
    jti,
    userId: user._id,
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
  };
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

  if (
    !record ||
    record.revokedAt ||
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

  const pair = await issueTokenPair({ db, config, user });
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

