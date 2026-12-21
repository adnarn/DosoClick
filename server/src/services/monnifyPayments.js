import { ObjectId } from "mongodb";

import { runInTransaction } from "../db/mongo.js";
import { creditWallet, getWallet } from "./ledger.js";
import { logAudit } from "./audit.js";
import { AppError, isDuplicateKeyError } from "../utils/errors.js";

const RESERVED_ACCOUNT_PAGE_SIZE = 25;
const RESERVED_ACCOUNT_MAX_PAGES = 10;
const TRANSACTION_STATUSES = new Set([
  "PAID",
  "PARTIALLY_PAID",
  "PENDING",
  "OVERPAID",
  "FAILED",
  "REVERSED",
  "EXPIRED",
]);

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const hasShortString = (value) =>
  typeof value === "string" && value.trim().length > 0 && value.length <= 200;

const syncUnavailable = async ({
  db,
  accountReference,
  source,
  reason,
  transactionReference,
  observedAccountReference,
}) => {
  await recordMonnifyReview({
    db,
    reason,
    source,
    accountReference,
    transactionReference,
    observedAccountReference,
  });
  throw new AppError(
    502,
    "PAYMENT_SYNC_UNAVAILABLE",
    "Payment sync unavailable.",
  );
};

const accountReferenceMismatch = (record, expectedReference) => {
  const references = [];
  if (Object.hasOwn(record, "accountReference")) {
    references.push(record.accountReference);
  }
  if (isRecord(record.product) && Object.hasOwn(record.product, "reference")) {
    references.push(record.product.reference);
  }
  return references.some(
    (reference) =>
      typeof reference !== "string" || reference !== expectedReference,
  );
};

const isValidReservedAccountTransaction = (transaction) =>
  isRecord(transaction) &&
  hasShortString(transaction.transactionReference) &&
  typeof transaction.paymentStatus === "string" &&
  TRANSACTION_STATUSES.has(transaction.paymentStatus) &&
  typeof transaction.currencyCode === "string" &&
  transaction.currencyCode.length === 3 &&
  typeof transaction.amountPaid === "number" &&
  Number.isFinite(transaction.amountPaid) &&
  transaction.amountPaid >= 0;

const isValidPage = (page, requestedPage) =>
  isRecord(page) &&
  Array.isArray(page.content) &&
  Number.isInteger(page.number) &&
  page.number === requestedPage &&
  Number.isInteger(page.size) &&
  page.size === RESERVED_ACCOUNT_PAGE_SIZE &&
  Number.isInteger(page.totalPages) &&
  page.totalPages >= 0 &&
  Number.isInteger(page.totalElements) &&
  page.totalElements >= page.content.length &&
  Number.isInteger(page.numberOfElements) &&
  page.numberOfElements === page.content.length &&
  typeof page.first === "boolean" &&
  typeof page.last === "boolean" &&
  typeof page.empty === "boolean" &&
  page.empty === (page.content.length === 0) &&
  page.content.every(isValidReservedAccountTransaction);

const findTransaction = async (db, transactionReference) =>
  db
    .collection("monnify_transactions")
    .findOne({ transactionReference });

export const getMonnifyDuplicateResult = async (db, transactionReference) => {
  const existing = await findTransaction(db, transactionReference);
  if (!existing) return null;
  return {
    duplicate: true,
    transactionId: existing.transactionId?.toString() || null,
    balance: existing.balanceAfter ?? null,
    creditedAmount: existing.creditedAmount ?? null,
    fee: existing.fee ?? 0,
  };
};

export const recordMonnifyReview = async ({
  db,
  reason,
  source = "webhook",
  eventType,
  transactionReference,
  accountReference,
  observedAccountReference,
}) => {
  await logAudit(db, {
    actorRole: "system",
    action: "wallet.funding.review_required",
    resourceType: "wallet",
    metadata: {
      provider: "monnify",
      source,
      reason,
      ...(hasShortString(eventType) ? { eventType } : {}),
      ...(hasShortString(transactionReference)
        ? { transactionReference }
        : {}),
      ...(hasShortString(accountReference) ? { accountReference } : {}),
      ...(hasShortString(observedAccountReference)
        ? { observedAccountReference }
        : {}),
    },
  });
};

export const creditVerifiedMonnifyTransaction = async ({
  db,
  client,
  account,
  transactionReference,
  grossAmount,
  fee,
  source,
}) => {
  const duplicate = await getMonnifyDuplicateResult(db, transactionReference);
  if (duplicate) return duplicate;

  try {
    return await runInTransaction(client, async (session) => {
      const now = new Date();
      const funding = {
        _id: new ObjectId(),
        transactionReference,
        accountReference: account.accountReference,
        userId: account.userId,
        source,
        status: "processing",
        createdAt: now,
      };
      await db
        .collection("monnify_transactions")
        .insertOne(funding, { session });

      const amount = grossAmount - fee;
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
            syncSource: source,
            transactionReference,
            accountReference: account.accountReference,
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
    const result = await getMonnifyDuplicateResult(db, transactionReference);
    if (result) return result;
    throw error;
  }
};

export const syncReservedAccountTransactions = async ({
  db,
  client,
  config,
  monnifyClient,
  account,
  actorId,
  actorRole,
  source,
}) => {
  const accountReference = account.accountReference;
  const pages = [];
  let totalPages;
  let totalElements;

  for (let pageNumber = 0; pageNumber < (totalPages ?? 1); pageNumber += 1) {
    const page = await monnifyClient.listReservedAccountTransactions(
      accountReference,
      pageNumber,
      RESERVED_ACCOUNT_PAGE_SIZE,
    );
    if (
      !isValidPage(page, pageNumber) ||
      (totalPages !== undefined &&
        (page.totalPages !== totalPages ||
          page.totalElements !== totalElements))
    ) {
      return syncUnavailable({
        db,
        accountReference,
        source,
        reason: "SYNC_RESPONSE_SHAPE_INVALID",
      });
    }

    if (pageNumber === 0) {
      totalPages = page.totalPages;
      totalElements = page.totalElements;
      if (totalPages > RESERVED_ACCOUNT_MAX_PAGES) {
        return syncUnavailable({
          db,
          accountReference,
          source,
          reason: "SYNC_PAGE_LIMIT_EXCEEDED",
        });
      }
    }
    pages.push(...page.content);
  }

  if (pages.length !== totalElements) {
    return syncUnavailable({
      db,
      accountReference,
      source,
      reason: "SYNC_RESPONSE_SHAPE_INVALID",
    });
  }

  const references = new Set();
  for (const transaction of pages) {
    if (references.has(transaction.transactionReference)) {
      return syncUnavailable({
        db,
        accountReference,
        source,
        reason: "SYNC_RESPONSE_SHAPE_INVALID",
      });
    }
    references.add(transaction.transactionReference);
  }

  const verifiedTransactions = [];
  for (const listedTransaction of pages) {
    const verified = await monnifyClient.verifyTransaction(
      listedTransaction.transactionReference,
    );
    if (
      !isRecord(verified) ||
      !hasShortString(verified.transactionReference) ||
      !TRANSACTION_STATUSES.has(verified.paymentStatus) ||
      typeof verified.currencyCode !== "string" ||
      verified.currencyCode.length !== 3 ||
      typeof verified.amountPaid !== "number" ||
      !Number.isFinite(verified.amountPaid) ||
      verified.amountPaid < 0
    ) {
      return syncUnavailable({
        db,
        accountReference,
        source,
        reason: "SYNC_VERIFICATION_SHAPE_INVALID",
      });
    }
    if (
      verified.transactionReference !==
      listedTransaction.transactionReference
    ) {
      return syncUnavailable({
        db,
        reason: "SYNC_TRANSACTION_REFERENCE_MISMATCH",
        source,
        accountReference,
        transactionReference: listedTransaction.transactionReference,
        observedAccountReference: verified.transactionReference,
      });
    }
    verifiedTransactions.push({ listedTransaction, verified });
  }

  let credited = 0;
  let alreadyCredited = 0;
  let ignored = 0;
  let flagged = 0;
  for (const { listedTransaction, verified } of verifiedTransactions) {
    const listedAccountMismatch = accountReferenceMismatch(
      listedTransaction,
      accountReference,
    );
    const verifiedAccountMismatch = accountReferenceMismatch(
      verified,
      accountReference,
    );
    if (listedAccountMismatch || verifiedAccountMismatch) {
      const observedAccountReference = verifiedAccountMismatch
        ? verified.accountReference ?? verified.product?.reference
        : listedTransaction.accountReference ??
          listedTransaction.product?.reference;
      await recordMonnifyReview({
        db,
        reason: "SYNC_ACCOUNT_REFERENCE_MISMATCH",
        source,
        transactionReference: listedTransaction.transactionReference,
        accountReference,
        observedAccountReference,
      });
      flagged += 1;
      continue;
    }

    if (
      listedTransaction.paymentStatus !== "PAID" ||
      listedTransaction.currencyCode !== "NGN" ||
      verified.paymentStatus !== "PAID" ||
      verified.currencyCode !== "NGN"
    ) {
      ignored += 1;
      continue;
    }

    if (
      !Number.isSafeInteger(verified.amountPaid) ||
      verified.amountPaid <= config.fundingFeeNaira
    ) {
      await recordMonnifyReview({
        db,
        reason: "INVALID_VERIFIED_AMOUNT",
        source,
        transactionReference: listedTransaction.transactionReference,
        accountReference,
      });
      flagged += 1;
      continue;
    }

    const result = await creditVerifiedMonnifyTransaction({
      db,
      client,
      account,
      transactionReference: listedTransaction.transactionReference,
      grossAmount: verified.amountPaid,
      fee: config.fundingFeeNaira,
      source,
    });
    if (result.duplicate) alreadyCredited += 1;
    else credited += 1;
  }

  const wallet = await getWallet(db, account.userId);
  await logAudit(db, {
    actorId,
    actorRole,
    action: "wallet.payments.synced",
    resourceType: "wallet",
    resourceId: account.userId,
    metadata: {
      provider: "monnify",
      source,
      accountReference,
      checked: pages.length,
      credited,
      alreadyCredited,
      ignored,
      flagged,
    },
  });

  return {
    checked: pages.length,
    credited,
    alreadyCredited,
    ignored,
    flagged,
    wallet,
  };
};
