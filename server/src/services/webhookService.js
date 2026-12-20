import crypto from "node:crypto";
import { ObjectId } from "mongodb";

import {
  AppError,
  isDuplicateKeyError,
  notFound,
  unauthorized,
} from "../utils/errors.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";
import { logAudit } from "./audit.js";
import { creditWallet } from "./ledger.js";
import { runInTransaction } from "../db/mongo.js";

/**
 * Placeholder wallet-funding webhook.
 * Signature is HMAC-SHA256 over the raw request body using the secret from
 * WALLET_FUNDING_WEBHOOK_SECRET. No real funding provider is integrated.
 */
export const signWebhookPayload = (rawBody, secret) =>
  `sha256=${crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex")}`;

export const verifyWebhookSignature = (rawBody, header, secret) => {
  if (!rawBody || !header || !secret) return false;
  const providedHex = String(header).trim().replace(/^sha256=/i, "");
  if (!/^[a-f\d]{64}$/i.test(providedHex)) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest();
  const provided = Buffer.from(providedHex, "hex");
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
};

export const processWalletFundingWebhook = async ({
  db,
  client,
  config,
  payload,
  rawBody,
  signatureHeader,
  logger,
}) => {
  if (
    !verifyWebhookSignature(rawBody, signatureHeader, config.webhookSecret)
  ) {
    throw unauthorized(
      "INVALID_SIGNATURE",
      "Webhook signature verification failed.",
    );
  }

  const userId = toObjectId(payload.data.userId);
  if (!userId) {
    throw new AppError(400, "INVALID_USER_ID", "Invalid userId in webhook payload.");
  }

  const existingEvent = await db
    .collection("webhook_events")
    .findOne({ eventId: payload.eventId });
  if (existingEvent) {
    return { duplicate: true, event: existingEvent };
  }

  try {
    return await runInTransaction(client, async (session) => {
      const now = new Date();
      const eventObjectId = new ObjectId();

      await db.collection("webhook_events").insertOne(
        {
          _id: eventObjectId,
          eventId: payload.eventId,
          type: payload.type,
          status: "processing",
          amount: payload.data.amount,
          currency: payload.data.currency || "NGN",
          reference: payload.data.reference,
          createdAt: now,
        },
        { session },
      );

      const user = await db
        .collection("users")
        .findOne({ _id: userId }, { session });
      if (!user) {
        throw notFound("USER_NOT_FOUND", "User not found.");
      }

      const credit = await creditWallet({
        db,
        session,
        userId,
        amount: payload.data.amount,
        currency: payload.data.currency || "NGN",
        idempotencyKey: `webhook:${payload.eventId}`,
        reference: payload.data.reference,
        reason: "wallet_funding",
        metadata: { source: "wallet_funding_webhook", eventId: payload.eventId },
        now,
      });

      const processedAt = new Date();
      await db.collection("webhook_events").updateOne(
        { _id: eventObjectId },
        {
          $set: {
            status: "processed",
            processedAt,
            userId,
            transactionId: credit.transaction._id,
          },
        },
        { session },
      );

      await logAudit(
        db,
        {
          actorId: null,
          actorRole: "system",
          action: "wallet.credited",
          resourceType: "wallet",
          resourceId: userId,
          amount: payload.data.amount,
          currency: payload.data.currency || "NGN",
          status: "completed",
          metadata: {
            source: "wallet_funding_webhook",
            eventId: payload.eventId,
            reference: payload.data.reference,
            transactionId: toObjectIdString(credit.transaction._id),
          },
        },
        session,
      );

      return {
        duplicate: false,
        event: {
          _id: eventObjectId,
          eventId: payload.eventId,
          status: "processed",
          transactionId: credit.transaction._id,
        },
        transactionId: toObjectIdString(credit.transaction._id),
        balance: credit.balanceAfter,
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const existing = await db
        .collection("webhook_events")
        .findOne({ eventId: payload.eventId });
      if (existing) {
        logger.info("Duplicate webhook event ignored", {
          eventId: payload.eventId,
        });
        return { duplicate: true, event: existing };
      }
    }
    throw error;
  }
};
