import bcrypt from "bcryptjs";

import { ROLES } from "../config/catalogue.js";
import { runInTransaction } from "../db/mongo.js";
import { badRequest, conflict, isDuplicateKeyError } from "../utils/errors.js";
import { toObjectIdString } from "../utils/ids.js";

export const normalizeEmail = (email) =>
  String(email || "").trim().toLowerCase();

export const sanitizeUser = (user) => ({
  id: toObjectIdString(user._id),
  email: user.email,
  name: user.name,
  role: user.role,
  status: user.status || "active",
  emailVerified: Boolean(user.emailVerified),
  phone: user.phone || null,
  createdAt: user.createdAt,
});

export const findUserByEmail = async (db, email) =>
  db.collection("users").findOne({ emailNormalized: normalizeEmail(email) });

const COMMON_PASSWORDS = new Set([
  "password",
  "password123",
  "12345678",
  "123456789",
  "qwerty123",
  "letmein",
  "welcome",
  "monkey",
  "dragon",
  "master",
  "login",
  "abc123",
  "football",
  "iloveyou",
  "starwars",
  "access",
  "admin",
  "root",
  "pass",
]);

const isCommonPassword = (password) => {
  const lower = String(password ?? "").toLowerCase();
  return COMMON_PASSWORDS.has(lower);
};

export const validatePassword = (password) => {
  const errors = [];
  if (typeof password !== "string" || password.length < 8) {
    errors.push("Password must be at least 8 characters.");
  }
  if (isCommonPassword(password)) {
    errors.push("Password is too common.");
  }
  return errors;
};

export const createUser = async ({
  db,
  client,
  email,
  name,
  password,
  phone,
  role = "user",
  status = "active",
  emailVerified = false,
  bcryptRounds = 12,
}) => {
  if (!ROLES.includes(role)) {
    throw new Error("Invalid role supplied to createUser.");
  }

  const passwordErrors = validatePassword(password);
  if (passwordErrors.length > 0) {
    throw badRequest("WEAK_PASSWORD", passwordErrors.join(" "));
  }

  const normalizedEmail = normalizeEmail(email);
  const now = new Date();
  const passwordHash = await bcrypt.hash(password, bcryptRounds);

  const userDoc = {
    email: String(email).trim(),
    emailNormalized: normalizedEmail,
    name: String(name).trim(),
    phone: phone ? String(phone).trim() : null,
    role,
    status,
    emailVerified: Boolean(emailVerified),
    failedLoginCount: 0,
    lockedUntil: null,
    passwordHash,
    createdAt: now,
    updatedAt: now,
  };

  try {
    const insertUserAndWallet = async (session) => {
      const result = await db.collection("users").insertOne(userDoc, { session });
      await db.collection("wallets").insertOne(
        {
          userId: result.insertedId,
          balanceKobo: 0,
          currency: "NGN",
          createdAt: now,
          updatedAt: now,
        },
        { session },
      );
      return { ...userDoc, _id: result.insertedId };
    };

    if (client) {
      return await runInTransaction(client, insertUserAndWallet);
    }
    return await insertUserAndWallet(undefined);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw conflict(
        "EMAIL_TAKEN",
        "An account with this email already exists.",
      );
    }
    throw error;
  }
};

export const verifyPassword = async (user, password) => {
  if (!user?.passwordHash) return false;
  return bcrypt.compare(password, user.passwordHash);
};

const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const MAX_FAILED_LOGINS = 5;

export const recordFailedLogin = async (db, userId) => {
  const now = new Date();
  const update = {
    $inc: { failedLoginCount: 1 },
    $set: { updatedAt: now },
  };

  const user = await db.collection("users").findOne({ _id: userId });
  const currentCount = (user?.failedLoginCount || 0) + 1;

  if (currentCount >= MAX_FAILED_LOGINS) {
    update.$set.lockedUntil = new Date(now.getTime() + LOCKOUT_DURATION_MS);
  }

  await db
    .collection("users")
    .updateOne({ _id: userId }, update);

  return { failedLoginCount: currentCount, locked: currentCount >= MAX_FAILED_LOGINS };
};

export const clearFailedLogins = async (db, userId) => {
  await db
    .collection("users")
    .updateOne({ _id: userId }, { $set: { failedLoginCount: 0, lockedUntil: null, updatedAt: new Date() } });
};

export const isAccountLocked = (user) => {
  if (!user) return false;
  if (user.status === "suspended") return true;
  if (!user.lockedUntil) return false;
  return new Date(user.lockedUntil) > new Date();
};

export const updateUserStatus = async (db, userId, status) => {
  if (!["active", "suspended"].includes(status)) {
    throw badRequest("INVALID_STATUS", "Status must be active or suspended.");
  }
  await db.collection("users").updateOne(
    { _id: userId },
    { $set: { status, updatedAt: new Date() } },
  );
};

export const verifyEmail = async (db, userId) => {
  await db.collection("users").updateOne(
    { _id: userId },
    { $set: { emailVerified: true, updatedAt: new Date() } },
  );
};
