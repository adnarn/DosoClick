import bcrypt from "bcryptjs";

import { ROLES } from "../config/catalogue.js";
import { runInTransaction } from "../db/mongo.js";
import { conflict, isDuplicateKeyError } from "../utils/errors.js";
import { toObjectIdString } from "../utils/ids.js";

export const normalizeEmail = (email) =>
  String(email || "").trim().toLowerCase();

export const sanitizeUser = (user) => ({
  id: toObjectIdString(user._id),
  email: user.email,
  name: user.name,
  role: user.role,
  createdAt: user.createdAt,
});

export const findUserByEmail = async (db, email) =>
  db.collection("users").findOne({ emailNormalized: normalizeEmail(email) });

export const createUser = async ({
  db,
  client,
  email,
  name,
  password,
  role = "user",
  bcryptRounds = 12,
}) => {
  if (!ROLES.includes(role)) {
    throw new Error("Invalid role supplied to createUser.");
  }

  const normalizedEmail = normalizeEmail(email);
  const now = new Date();
  const passwordHash = await bcrypt.hash(password, bcryptRounds);

  const userDoc = {
    email: String(email).trim(),
    emailNormalized: normalizedEmail,
    name: String(name).trim(),
    role,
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
          balance: 0,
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
