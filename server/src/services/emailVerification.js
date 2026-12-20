import crypto from "node:crypto";
import { ObjectId } from "mongodb";

import { unauthorized, badRequest, notFound } from "../utils/errors.js";
import { toObjectId } from "../utils/ids.js";
import { redactForLog } from "../utils/redact.js";

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const hashToken = (token) =>
  crypto.createHash("sha256").update(String(token)).digest("hex");

export const createEmailVerificationToken = async ({ db, userId, email }) => {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);

  await db.collection("email_verification_tokens").insertOne({
    _id: new ObjectId(),
    userId: toObjectId(userId),
    email,
    tokenHash,
    usedAt: null,
    expiresAt,
    createdAt: new Date(),
  });

  return token;
};

export const verifyEmailToken = async ({ db, token }) => {
  const tokenHash = hashToken(token);
  const record = await db
    .collection("email_verification_tokens")
    .findOne({ tokenHash, usedAt: null });

  if (!record) {
    throw unauthorized("INVALID_TOKEN", "Invalid or expired verification token.");
  }

  if (record.expiresAt.getTime() <= Date.now()) {
    throw unauthorized("INVALID_TOKEN", "Invalid or expired verification token.");
  }

  return record;
};

export const markEmailTokenUsed = async (db, tokenId) => {
  await db
    .collection("email_verification_tokens")
    .updateOne({ _id: tokenId }, { $set: { usedAt: new Date() } });
};

export const consumeEmailVerificationToken = async ({ db, token }) => {
  const record = await verifyEmailToken({ db, token });
  await markEmailTokenUsed(db, record._id);
  return record;
};

export const createPasswordResetToken = async ({ db, userId, email }) => {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);

  await db.collection("password_reset_tokens").insertOne({
    _id: new ObjectId(),
    userId: toObjectId(userId),
    email,
    tokenHash,
    usedAt: null,
    expiresAt,
    createdAt: new Date(),
  });

  return token;
};

export const consumePasswordResetToken = async ({ db, token }) => {
  const tokenHash = hashToken(token);
  const record = await db
    .collection("password_reset_tokens")
    .findOne({ tokenHash, usedAt: null });

  if (!record) {
    throw unauthorized("INVALID_TOKEN", "Invalid or expired reset token.");
  }

  if (record.expiresAt.getTime() <= Date.now()) {
    throw unauthorized("INVALID_TOKEN", "Invalid or expired reset token.");
  }

  await db
    .collection("password_reset_tokens")
    .updateOne({ _id: record._id }, { $set: { usedAt: new Date() } });

  return record;
};

export const resetUserPassword = async (db, userId, password, bcryptRounds = 12) => {
  const bcrypt = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, bcryptRounds);
  await db
    .collection("users")
    .updateOne(
      { _id: toObjectId(userId) },
      {
        $set: {
          passwordHash,
          failedLoginCount: 0,
          lockedUntil: null,
          updatedAt: new Date(),
        },
      },
    );
};

export const redactTokenRecord = (record) => ({
  ...record,
  tokenHash: undefined,
});
