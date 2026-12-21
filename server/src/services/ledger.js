import { ObjectId } from "mongodb";

import { badRequest, notFound, paymentRequired } from "../utils/errors.js";
import { toObjectIdString } from "../utils/ids.js";

/**
 * Append-only wallet ledger.
 *
 * Collections:
 * - wallets: { userId, balance, currency, updatedAt, createdAt }
 * - transactions: append-only credit/debit entries with balanceBefore/After
 *
 * Every credit/debit requires an idempotencyKey; the unique index on
 * { userId, idempotencyKey } guarantees a debit can only be applied once.
 * All mutating helpers accept a MongoDB session so callers can commit the
 * ledger update atomically with related documents (service request, webhook).
 */

const assertAmount = (amount) => {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw badRequest("INVALID_AMOUNT", "Amount must be a positive integer.");
  }
};

export const debitWallet = async ({
  db,
  session,
  userId,
  amount,
  currency = "NGN",
  idempotencyKey,
  reference,
  serviceRequestId = null,
  metadata = {},
  now = new Date(),
}) => {
  assertAmount(amount);
  if (!idempotencyKey) {
    throw badRequest(
      "IDEMPOTENCY_KEY_REQUIRED",
      "An idempotency key is required for every debit.",
    );
  }

  const wallet = await db.collection("wallets").findOneAndUpdate(
    { userId, balance: { $gte: amount } },
    { $inc: { balance: -amount }, $set: { updatedAt: now } },
    { returnDocument: "after", session },
  );

  if (!wallet) {
    const existing = await db.collection("wallets").findOne({ userId }, { session });
    if (!existing) {
      throw notFound("WALLET_NOT_FOUND", "Wallet not found.");
    }
    throw paymentRequired(
      "INSUFFICIENT_BALANCE",
      "Insufficient wallet balance.",
    );
  }

  const balanceAfter = wallet.balance;
  const balanceBefore = balanceAfter + amount;
  const transaction = {
    _id: new ObjectId(),
    userId,
    type: "debit",
    reason: "service_purchase",
    amount,
    currency,
    balanceBefore,
    balanceAfter,
    status: "completed",
    idempotencyKey,
    reference: reference || `DEBIT-${Date.now()}`,
    serviceRequestId: serviceRequestId || null,
    metadata,
    createdAt: now,
  };

  await db.collection("transactions").insertOne(transaction, { session });

  return { transaction, balanceBefore, balanceAfter, wallet };
};

export const creditWallet = async ({
  db,
  session,
  userId,
  amount,
  currency = "NGN",
  idempotencyKey,
  reference,
  reason = "wallet_funding",
  serviceRequestId = null,
  metadata = {},
  grossAmount = null,
  fee = 0,
  now = new Date(),
}) => {
  assertAmount(amount);
  if (
    grossAmount !== null &&
    (!Number.isInteger(grossAmount) || grossAmount - fee !== amount)
  ) {
    throw badRequest("INVALID_FUNDING_AMOUNT", "Funding amount details are invalid.");
  }
  if (!Number.isInteger(fee) || fee < 0) {
    throw badRequest("INVALID_FUNDING_FEE", "Funding fee must be a non-negative integer.");
  }
  if (!idempotencyKey) {
    throw badRequest(
      "IDEMPOTENCY_KEY_REQUIRED",
      "An idempotency key is required for every credit.",
    );
  }

  const wallet = await db.collection("wallets").findOneAndUpdate(
    { userId },
    {
      $inc: { balance: amount },
      $set: { updatedAt: now },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true, returnDocument: "after", session },
  );

  const balanceAfter = wallet.balance;
  const balanceBefore = balanceAfter - amount;
  const transaction = {
    _id: new ObjectId(),
    userId,
    type: "credit",
    reason,
    amount,
    currency,
    balanceBefore,
    balanceAfter,
    status: "completed",
    idempotencyKey,
    reference: reference || `CREDIT-${Date.now()}`,
    serviceRequestId: serviceRequestId || null,
    metadata,
    ...(grossAmount === null ? {} : { grossAmount, fee }),
    createdAt: now,
  };

  await db.collection("transactions").insertOne(transaction, { session });

  return { transaction, balanceBefore, balanceAfter, wallet };
};

export const getWallet = async (db, userId) => {
  const wallet = await db.collection("wallets").findOne({ userId });
  if (!wallet) {
    return { balance: 0, currency: "NGN", updatedAt: null };
  }
  return {
    balance: wallet.balance,
    currency: wallet.currency || "NGN",
    updatedAt: wallet.updatedAt,
  };
};

export const listTransactions = async (db, userId, { limit = 50 } = {}) => {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const docs = await db
    .collection("transactions")
    .find({ userId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(safeLimit)
    .toArray();

  return docs.map((doc) => ({
    id: toObjectIdString(doc._id),
    type: doc.type,
    reason: doc.reason || null,
    amount: doc.amount,
    currency: doc.currency,
    balanceBefore: doc.balanceBefore,
    balanceAfter: doc.balanceAfter,
    status: doc.status,
    reference: doc.reference,
    serviceRequestId: toObjectIdString(doc.serviceRequestId),
    ...(doc.grossAmount === undefined
      ? {}
      : { grossAmount: doc.grossAmount, fee: doc.fee || 0 }),
    createdAt: doc.createdAt,
  }));
};
