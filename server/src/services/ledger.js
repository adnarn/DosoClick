import { ObjectId } from "mongodb";

import { badRequest, notFound, paymentRequired } from "../utils/errors.js";
import { toObjectIdString } from "../utils/ids.js";
import { koboToNaira, nairaToKobo } from "../utils/money.js";

/**
 * Append-only wallet ledger.
 *
 * Collections:
 * - wallets: { userId, balanceKobo, currency, updatedAt, createdAt }
 * - transactions: append-only credit/debit entries in integer kobo
 *
 * Every credit/debit requires an idempotencyKey; the unique index on
 * { userId, idempotencyKey } guarantees a debit can only be applied once.
 * All mutating helpers accept a MongoDB session so callers can commit the
 * ledger update atomically with related documents (service request, webhook).
 */

const assertKoboAmount = (amountKobo) => {
  if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
    throw badRequest("INVALID_AMOUNT", "Amount must be a positive value.");
  }
};

const serializeWallet = (wallet) =>
  wallet
    ? {
        userId: wallet.userId,
        balance: koboToNaira(wallet.balanceKobo),
        currency: wallet.currency || "NGN",
        createdAt: wallet.createdAt,
        updatedAt: wallet.updatedAt,
      }
    : null;

const serializeLedgerTransaction = (transaction) => ({
  _id: transaction._id,
  userId: transaction.userId,
  type: transaction.type,
  reason: transaction.reason,
  amount: koboToNaira(transaction.amountKobo),
  currency: transaction.currency,
  balanceBefore: koboToNaira(transaction.balanceBeforeKobo),
  balanceAfter: koboToNaira(transaction.balanceAfterKobo),
  status: transaction.status,
  idempotencyKey: transaction.idempotencyKey,
  reference: transaction.reference,
  serviceRequestId: transaction.serviceRequestId,
  metadata: transaction.metadata,
  ...(transaction.grossAmountKobo === undefined
    ? {}
    : {
        grossAmount: koboToNaira(transaction.grossAmountKobo),
        fee: koboToNaira(transaction.feeKobo),
      }),
  createdAt: transaction.createdAt,
});

export const debitWallet = async ({
  db,
  session,
  userId,
  amount,
  currency = "NGN",
  idempotencyKey,
  reference,
  reason = "service_purchase",
  serviceRequestId = null,
  metadata = {},
  now = new Date(),
}) => {
  const amountKobo = nairaToKobo(amount);
  assertKoboAmount(amountKobo);
  if (!idempotencyKey) {
    throw badRequest(
      "IDEMPOTENCY_KEY_REQUIRED",
      "An idempotency key is required for every debit.",
    );
  }

  const wallet = await db.collection("wallets").findOneAndUpdate(
    { userId, balanceKobo: { $gte: amountKobo } },
    { $inc: { balanceKobo: -amountKobo }, $set: { updatedAt: now } },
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

  const balanceAfterKobo = wallet.balanceKobo;
  const balanceBeforeKobo = balanceAfterKobo + amountKobo;
  const transaction = {
    _id: new ObjectId(),
    userId,
    type: "debit",
    reason,
    amountKobo,
    currency,
    balanceBeforeKobo,
    balanceAfterKobo,
    status: "completed",
    idempotencyKey,
    reference: reference || `DEBIT-${Date.now()}`,
    serviceRequestId: serviceRequestId || null,
    metadata,
    createdAt: now,
  };

  await db.collection("transactions").insertOne(transaction, { session });

  return {
    transaction: serializeLedgerTransaction(transaction),
    balanceBefore: koboToNaira(balanceBeforeKobo),
    balanceAfter: koboToNaira(balanceAfterKobo),
    wallet: serializeWallet(wallet),
  };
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
  amountKobo: specifiedAmountKobo,
  grossAmountKobo: specifiedGrossAmountKobo,
  feeKobo: specifiedFeeKobo,
  now = new Date(),
}) => {
  const amountKobo =
    specifiedAmountKobo === undefined
      ? nairaToKobo(amount)
      : specifiedAmountKobo;
  const grossAmountKobo =
    specifiedGrossAmountKobo === undefined
      ? grossAmount === null
        ? null
        : nairaToKobo(grossAmount)
      : specifiedGrossAmountKobo;
  const feeInKobo =
    specifiedFeeKobo === undefined ? nairaToKobo(fee) : specifiedFeeKobo;

  assertKoboAmount(amountKobo);
  if (
    grossAmountKobo !== null &&
    (!Number.isSafeInteger(grossAmountKobo) ||
      !Number.isSafeInteger(feeInKobo) ||
      feeInKobo < 0 ||
      grossAmountKobo - feeInKobo !== amountKobo)
  ) {
    throw badRequest("INVALID_FUNDING_AMOUNT", "Funding amount details are invalid.");
  }
  if (!Number.isSafeInteger(feeInKobo) || feeInKobo < 0) {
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
      $inc: { balanceKobo: amountKobo },
      $set: { updatedAt: now },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true, returnDocument: "after", session },
  );

  const balanceAfterKobo = wallet.balanceKobo;
  const balanceBeforeKobo = balanceAfterKobo - amountKobo;
  const transaction = {
    _id: new ObjectId(),
    userId,
    type: "credit",
    reason,
    amountKobo,
    currency,
    balanceBeforeKobo,
    balanceAfterKobo,
    status: "completed",
    idempotencyKey,
    reference: reference || `CREDIT-${Date.now()}`,
    serviceRequestId: serviceRequestId || null,
    metadata,
    ...(grossAmountKobo === null
      ? {}
      : { grossAmountKobo, feeKobo: feeInKobo }),
    createdAt: now,
  };

  await db.collection("transactions").insertOne(transaction, { session });

  return {
    transaction: serializeLedgerTransaction(transaction),
    balanceBefore: koboToNaira(balanceBeforeKobo),
    balanceAfter: koboToNaira(balanceAfterKobo),
    wallet: serializeWallet(wallet),
  };
};

export const getWallet = async (db, userId) => {
  const wallet = await db.collection("wallets").findOne({ userId });
  if (!wallet) {
    return { balance: 0, currency: "NGN", updatedAt: null };
  }
  const balanceKobo =
    wallet.balanceKobo === undefined
      ? nairaToKobo(wallet.balance)
      : wallet.balanceKobo;
  if (!Number.isSafeInteger(balanceKobo) || balanceKobo < 0) {
    throw new TypeError("Wallet balance is not a valid kobo amount.");
  }
  return {
    balance: koboToNaira(balanceKobo),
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
    amount:
      doc.amountKobo === undefined
        ? doc.amount
        : koboToNaira(doc.amountKobo),
    currency: doc.currency,
    balanceBefore:
      doc.balanceBeforeKobo === undefined
        ? doc.balanceBefore
        : koboToNaira(doc.balanceBeforeKobo),
    balanceAfter:
      doc.balanceAfterKobo === undefined
        ? doc.balanceAfter
        : koboToNaira(doc.balanceAfterKobo),
    status: doc.status,
    reference: doc.reference,
    serviceRequestId: toObjectIdString(doc.serviceRequestId),
    ...(doc.grossAmountKobo !== undefined
      ? {
          grossAmount: koboToNaira(doc.grossAmountKobo),
          fee: koboToNaira(doc.feeKobo || 0),
        }
      : doc.grossAmount === undefined
        ? {}
        : { grossAmount: doc.grossAmount, fee: doc.fee || 0 }),
    createdAt: doc.createdAt,
  }));
};
