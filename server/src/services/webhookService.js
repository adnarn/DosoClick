import { createHmac, timingSafeEqual } from "node:crypto";

import {
  creditVerifiedMonnifyTransaction,
  getMonnifyDuplicateResult,
  recordMonnifyReview,
} from "./monnifyPayments.js";
import { AppError } from "../utils/errors.js";
import { nairaToKobo, parseVerifiedNairaAmount } from "../utils/money.js";

const isShortString = (value) =>
  typeof value === "string" && value.trim().length > 0 && value.length <= 200;

export const signMonnifyWebhookPayload = (rawBody, secretKey) =>
  createHmac("sha512", secretKey).update(rawBody).digest("hex");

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
  return (
    expected.length === received.length &&
    timingSafeEqual(expected, received)
  );
};

const reviewWebhook = async ({
  db,
  reason,
  eventType,
  transactionReference,
  accountReference,
}) => {
  await recordMonnifyReview({
    db,
    reason,
    eventType,
    transactionReference,
    accountReference,
    source: "webhook",
  });
  return { reviewRequired: true, reason };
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
    return reviewWebhook({ db, reason: "MISSING_EVENT_TYPE" });
  }
  if (payload.eventType !== "SUCCESSFUL_TRANSACTION") {
    return { ignored: true };
  }

  const eventData = payload.eventData;
  const transactionReference = eventData?.transactionReference;
  const accountReference = eventData?.product?.reference;
  if (!isShortString(transactionReference)) {
    return reviewWebhook({
      db,
      reason: "MISSING_TRANSACTION_REFERENCE",
      eventType: payload.eventType,
      accountReference,
    });
  }
  if (eventData?.product?.type !== "RESERVED_ACCOUNT") {
    return reviewWebhook({
      db,
      reason: "NOT_A_RESERVED_ACCOUNT_PAYMENT",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }
  if (!isShortString(accountReference)) {
    return reviewWebhook({
      db,
      reason: "MISSING_ACCOUNT_REFERENCE",
      eventType: payload.eventType,
      transactionReference,
    });
  }

  const duplicate = await getMonnifyDuplicateResult(db, transactionReference);
  if (duplicate) return duplicate;

  const account = await db
    .collection("wallet_accounts")
    .findOne({ accountReference });
  if (!account) {
    return reviewWebhook({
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
    return reviewWebhook({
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
    return reviewWebhook({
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
    return reviewWebhook({
      db,
      reason: "VERIFICATION_REFERENCE_MISMATCH",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }
  if (
    eventData.paymentStatus !== "PAID" ||
    verified?.paymentStatus !== "PAID"
  ) {
    return reviewWebhook({
      db,
      reason: "TRANSACTION_NOT_PAID",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }
  if (eventData.currency !== "NGN" || verified?.currency !== "NGN") {
    return reviewWebhook({
      db,
      reason: "TRANSACTION_NOT_NGN",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }

  const grossAmountKobo = parseVerifiedNairaAmount(verified?.amountPaid);
  if (grossAmountKobo === null) {
    return reviewWebhook({
      db,
      reason: "INVALID_VERIFIED_AMOUNT",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }
  const feeKobo = nairaToKobo(config.fundingFeeNaira);
  if (!Number.isSafeInteger(feeKobo) || feeKobo < 0) {
    throw new AppError(
      500,
      "INVALID_FUNDING_FEE",
      "Funding fee is not configured correctly.",
    );
  }
  if (grossAmountKobo <= feeKobo) {
    return reviewWebhook({
      db,
      reason: "FUNDING_FEE_EXCEEDS_AMOUNT",
      eventType: payload.eventType,
      transactionReference,
      accountReference,
    });
  }

  return creditVerifiedMonnifyTransaction({
    db,
    client,
    account,
    transactionReference,
    grossAmountKobo,
    feeKobo,
    source: "webhook",
  });
};
