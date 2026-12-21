import { createHmac, timingSafeEqual } from "node:crypto";
import { ObjectId } from "mongodb";

import { runInTransaction } from "../db/mongo.js";
import { creditWallet } from "./ledger.js";
import { logAudit } from "./audit.js";
import { AppError, isDuplicateKeyError } from "../utils/errors.js";

const isShortString = (value) =>
  typeof value === "string" && value.trim().length > 0 && value.length <= 200;

export const signMonnifyWebhookPayload = (rawBody, secretKey) =>
  createHmac("sha512", secretKey)
    .update(rawBody)
    .digest("hex");

export const verifyMonnifyWebhookSignature = (
  rawBody,
  signature,
  secretKey,
) => {
  if (
    !Buffer.isBuffer(rawBody) ||
    typeof signature !== "string" ||
    !/^[a-f\d]{128}$/i.test(signature) ||
    typeof secretKey !== "string" ||
    !secretKey
  ) {
    return false;
  }

  const expected = Buffer.from(
    signMonnifyWebhookPayload(rawBody, secretKey),
    "hex",
  );
  const received = Buffer.from(signature, "hex");
  return expected.length === received.length && timingSafeEqual(expected, received);
};

const recordForReview = async ({
  db,
  reason,
  eventType,
  transactionReference,
  accountReference,
}) => {
  await logAudit(db, {
    actorRole: "system",
    action: "wallet.funding.review_required",
    resourceType: "wallet",
    metadata: {
      provider: "monnify",
      reason,
      ...(isShortString(eventType) ? { eventType } : {}),
      ...(isShortString(transactionReference)
        ? { transactionReference }
        : {}),
      ...(isShortString(accountReference) ? { accountReference } : {}),
    },
  });
  return { reviewRequired: true, reason };
};

const duplicateResult = async (db, transactionReference) => {
  const existing = await db
    .collection("monnify_transactions")
    .findOne({ transactionReference });
  if (!existing) return null;
  return {
    duplicate: true,
    transactionId: existing.transactionId?.toString() || null,
    balance: existing.balanceAfter ?? null,
    creditedAmount: existing.creditedAmount ?? null,
    fee: existing.fee ?? 0,
  };
};

export const processMonnifyWebhook = async ({
  db,
  client,
  config,
  monnifyClient,
  payload,
}) => {
  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    typeof payload.eventType !== "string" ||
    !payload.eventType.trim()
  ) {
    return recordForReview({
      db,
      reason: "MISSING_EVENT_TYPE",
    });
  }
  if (payload?.eventType !== "SUCCESSFUL_TRANSACTION") {
    return { ignored: true };
  }

  const eventData = payload.eventData;
  const transactionReference = eventData?.transactionReference;
  const accountReference = eventData?.product?.reference;
  if (!isShortString(transactionReference)) {
    return recordForReview({
      db,
      reason: "MISSING_TRANSACTION_REFERENCE",
      eventType: payload.eventType,
      accountReference,
    });
  }
  if (eventData?.product?.type !== "RESERVED_ACCOUNT") {
    return recordForReview({
      db,
      reason: "NOT_A_RESERVED_ACCOUNT_PAYMENT",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }
  if (!isShortString(accountReference)) {
    return recordForReview({
      db,
      reason: "MISSING_ACCOUNT_REFERENCE",
      eventType: payload.eventType,
      transactionReference,
    });
  }

  const duplicate = await duplicateResult(db, transactionReference);
  if (duplicate) return duplicate;

  const account = await db
    .collection("wallet_accounts")
    .findOne({ accountReference });
  if (!account) {
    return recordForReview({
      db,
      reason: "UNKNOWN_RESERVED_ACCOUNT",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }

  const destinationAccountNumber =
    eventData?.destinationAccountInformation?.accountNumber;
  if (
    destinationAccountNumber !== undefined &&
    (typeof destinationAccountNumber !== "string" ||
      !account.accounts?.some(
        (savedAccount) =>
          savedAccount.accountNumber === destinationAccountNumber,
      ))
  ) {
    return recordForReview({
      db,
      reason: "DESTINATION_ACCOUNT_MISMATCH",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }

  const ownerExists = await db
    .collection("users")
    .findOne({ _id: account.userId }, { projection: { _id: 1 } });
  if (!ownerExists) {
    return recordForReview({
      db,
      reason: "UNKNOWN_WALLET_OWNER",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }
  if (!monnifyClient?.configured) {
    throw new AppError(
      503,
      "MONNIFY_NOT_CONFIGURED",
      "The payment provider is not configured.",
    );
  }

  const verified = await monnifyClient.verifyTransaction(transactionReference);
  const verifiedProductReference = verified?.product?.reference;
  if (
    verified?.transactionReference !== transactionReference ||
    (verifiedProductReference !== undefined &&
      verifiedProductReference !== accountReference)
  ) {
    return recordForReview({
      db,
      reason: "VERIFICATION_REFERENCE_MISMATCH",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }
  if (
    eventData.paymentStatus !== "PAID" ||
    verified.paymentStatus !== "PAID"
  ) {
    return recordForReview({
      db,
      reason: "TRANSACTION_NOT_PAID",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }
  if (eventData.currency !== "NGN" || verified.currencyCode !== "NGN") {
    return recordForReview({
      db,
      reason: "TRANSACTION_NOT_NGN",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }

  const grossAmount = Number(verified.amountPaid);
  if (!Number.isSafeInteger(grossAmount) || grossAmount <= 0) {
    return recordForReview({
      db,
      reason: "INVALID_VERIFIED_AMOUNT",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }
  const fee = config.fundingFeeNaira;
  const amount = grossAmount - fee;
  if (amount <= 0) {
    return recordForReview({
      db,
      reason: "FUNDING_FEE_EXCEEDS_AMOUNT",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }

  try {
    return await runInTransaction(client, async (session) => {
      const now = new Date();
      const funding = {
        _id: new ObjectId(),
        transactionReference,
        accountReference,
        userId: account.userId,
        status: "processing",
        createdAt: now,
      };
      await db
        .collection("monnify_transactions")
        .insertOne(funding, { session });

      const credit = await creditWallet({
        db,
        session,
        userId: account.userId,
        amount,
        grossAmount,
        fee,
        idempotencyKey: `monnify:${transactionReference}`,
        reference: transactionReference,
        reason: "wallet_funding",
        metadata: { source: "monnify", transactionReference },
        now,
      });

      const notificationBody =
        fee > 0
          ? `Your wallet was funded with NGN ${grossAmount}. A funding fee of NGN ${fee} was deducted.`
          : `Your wallet was funded with NGN ${grossAmount}.`;
      await db.collection("notifications").insertOne(
        {
          userId: account.userId,
          type: "wallet_funded",
          title: "Wallet funded",
          body: notificationBody,
          requestId: null,
          serviceId: null,
          readAt: null,
          createdAt: now,
        },
        { session },
      );

      await logAudit(
        db,
        {
          actorRole: "system",
          action: "wallet.credited",
          resourceType: "wallet",
          resourceId: account.userId,
          amount,
          currency: "NGN",
          status: "completed",
          metadata: {
            source: "monnify",
            transactionReference,
            accountReference,
            grossAmount,
            fee,
            creditedAmount: amount,
          },
          createdAt: now,
        },
        session,
      );

      const transactionId = credit.transaction._id;
      await db.collection("monnify_transactions").updateOne(
        { _id: funding._id },
        {
          $set: {
            status: "processed",
            transactionId,
            grossAmount,
            fee,
            creditedAmount: amount,
            balanceAfter: credit.balanceAfter,
            processedAt: now,
          },
        },
        { session },
      );

      return {
        duplicate: false,
        transactionId: transactionId.toString(),
        balance: credit.balanceAfter,
        creditedAmount: amount,
        fee,
      };
    });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    const result = await duplicateResult(db, transactionReference);
    if (result) return result;
    throw error;
  }
};
