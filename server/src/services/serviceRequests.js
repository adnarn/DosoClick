import { ObjectId } from "mongodb";

import { runInTransaction } from "../db/mongo.js";
import {
  validateServiceInputs,
} from "../config/serviceValidation.js";
import {
  MAX_PIN_PURCHASE_QUANTITY,
  getServiceFulfilment,
  isAutoService,
  isStockService,
  parsePinPurchaseQuantity,
} from "../../../shared/serviceFulfilment.mjs";
import { executeProviderOperation } from "../providers/index.js";
import {
  buildPinStockRequestResult,
  notifyLowStock,
  redactPinResultFields,
  reserveStockItems,
} from "./pinStock.js";
import {
  AppError,
  badRequest,
  conflict,
  forbidden,
  isDuplicateKeyError,
  unprocessable,
} from "../utils/errors.js";
import { hashServiceInputs } from "../utils/hash.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";
import {
  displayServiceInputs,
  isSensitiveField,
  maskSensitiveValue,
  maskServiceInputs,
} from "../utils/encryption.js";
import { redactString } from "../utils/redact.js";
import { logAudit } from "./audit.js";
import { creditWallet, debitWallet } from "./ledger.js";
import { createRequestNotification } from "./notifications.js";
import { sendEmailSafely } from "../email/send.js";
import {
  buildRequestCompletedEmail,
  buildRequestFailedEmail,
} from "../email/templates.js";

export const createServiceRequestReference = (requestId) =>
  `SRV-${toObjectIdString(requestId).toUpperCase()}`;

export const getServiceRequestReference = (request) =>
  request?.reference ||
  request?.providerReference ||
  (request?._id ? createServiceRequestReference(request._id) : null);

/**
 * Redact encrypted inputs and PIN results after their retention windows. The
 * ciphertext and IV/auth tag are removed so the original values cannot be
 * decrypted.
 */
export const redactExpiredSensitiveInputs = async (
  db,
  { retentionDays = 3, pinRetentionDays = 90, now = new Date() } = {},
) => {
  const parsedDays = Number(retentionDays);
  const safeDays =
    Number.isFinite(parsedDays) && parsedDays > 0 ? parsedDays : 3;
  const parsedPinDays = Number(pinRetentionDays);
  const safePinDays =
    Number.isFinite(parsedPinDays) && parsedPinDays > 0
      ? parsedPinDays
      : 90;
  const cutoff = new Date(now.getTime() - safeDays * 24 * 60 * 60 * 1000);
  const pinCutoff = new Date(
    now.getTime() - safePinDays * 24 * 60 * 60 * 1000,
  );
  const docs = await db
    .collection("service_requests")
    .find({
      $or: [
        {
          createdAt: { $lte: cutoff },
          maskedInputs: { $exists: true },
        },
        {
          resultType: "pin",
          completedAt: { $lte: pinCutoff },
          result: { $exists: true },
        },
      ],
    })
    .project({
      _id: 1,
      createdAt: 1,
      completedAt: 1,
      requestType: 1,
      resultType: 1,
      maskedInputs: 1,
      result: 1,
    })
    .toArray();

  let redacted = 0;
  for (const doc of docs) {
    const nextInputs = {};
    const update = {};
    let changed = false;
    if (doc.createdAt && new Date(doc.createdAt) <= cutoff) {
      Object.entries(doc.maskedInputs || {}).forEach(([name, value]) => {
        if (
          value &&
          typeof value === "object" &&
          value.encrypted &&
          !value.redacted &&
          (value.iv || value.data || value.authTag)
        ) {
          nextInputs[name] = {
            encrypted: true,
            redacted: true,
            masked: "[REDACTED]",
          };
          changed = true;
          return;
        }
        nextInputs[name] = value;
      });
      if (changed) {
        update.maskedInputs = nextInputs;
        update.sensitiveInputsRedactedAt = now;
      }
    }

    let nextResult =
      doc.result && typeof doc.result === "object" ? { ...doc.result } : null;
    let resultChanged = false;
    if (
      doc.resultType === "pin" &&
      doc.completedAt &&
      new Date(doc.completedAt) <= pinCutoff &&
      nextResult
    ) {
      const redacted = redactPinResultFields(nextResult);
      if (redacted.changed) {
        nextResult = redacted.result;
        resultChanged = true;
        update.result = nextResult;
        update.pinResultRedactedAt = now;
      }
    }

    if (
      doc.requestType === "bulk_job" &&
      doc.createdAt &&
      new Date(doc.createdAt) <= cutoff &&
      nextResult
    ) {
      let bulkResultChanged = false;
      for (const fieldName of [
        "name",
        "nin",
        "firstName",
        "lastName",
        "dateOfBirth",
        "oldTrackingId",
      ]) {
        const value = nextResult[fieldName];
        if (
          value &&
          typeof value === "object" &&
          value.encrypted &&
          !value.redacted &&
          (value.iv || value.data || value.authTag)
        ) {
          nextResult[fieldName] = {
            encrypted: true,
            redacted: true,
            masked: "[REDACTED]",
          };
          bulkResultChanged = true;
        }
      }
      if (bulkResultChanged) {
        resultChanged = true;
        update.result = nextResult;
        update.bulkResultRedactedAt = now;
      }
    }

    if (!changed && !resultChanged) continue;
    update.updatedAt = now;
    await db.collection("service_requests").updateOne(
      { _id: doc._id },
      { $set: update },
    );
    redacted += 1;
  }

  return redacted;
};

export const backfillServiceRequestReferences = async (db) => {
  const collection = db.collection("service_requests");
  const missing = await collection
    .find(
      {
        $or: [
          { reference: { $exists: false } },
          { reference: null },
          { reference: "" },
        ],
      },
      { projection: { _id: 1 } },
    )
    .toArray();

  if (missing.length === 0) return 0;

  const result = await collection.bulkWrite(
    missing.map((doc) => ({
      updateOne: {
        filter: {
          _id: doc._id,
          $or: [
            { reference: { $exists: false } },
            { reference: null },
            { reference: "" },
          ],
        },
        update: {
          $set: {
            reference: createServiceRequestReference(doc._id),
          },
        },
      },
    })),
    { ordered: false },
  );

  return result.modifiedCount;
};

export const listServiceHistory = async (db, userId, { limit = 50 } = {}) => {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const docs = await db
    .collection("service_requests")
    .find({ userId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(safeLimit)
    .toArray();

  return docs.map((doc) => ({
    id: toObjectIdString(doc._id),
    serviceId: doc.serviceId,
    serviceName: doc.serviceName,
    category: doc.category || null,
    amount: doc.amount,
    quantity:
      doc.quantity || (Array.isArray(doc.result?.pins) ? doc.result.pins.length : 1),
    currency: doc.currency || "NGN",
    status: doc.status,
    reference: getServiceRequestReference(doc),
    refundReference: doc.refundReference || null,
    maskedInputs: displayServiceInputs(doc.maskedInputs || {}),
    mock: Boolean(doc.result?.mock),
    createdAt: doc.createdAt,
    completedAt: doc.completedAt || null,
    refundedAt: doc.refundedAt || null,
  }));
};

export const buildPendingResponse = (request, replay = false) => ({
  success: true,
  requestId: toObjectIdString(request._id),
  serviceId: request.serviceId,
  serviceName: request.serviceName,
  status: request.status,
  amount: request.amount,
  currency: request.currency,
  balance: request.balanceAfterDebit,
  reference: getServiceRequestReference(request),
  providerReference: request.providerReference || null,
  maskedInputs: displayServiceInputs(request.maskedInputs || {}),
  result:
    request.resultType === "pin"
      ? null
      : request.result || null,
  message: "Request submitted and awaiting staff/admin fulfilment.",
  ...(replay ? { idempotentReplay: true } : {}),
});

export const buildCompletedResponse = (
  request,
  replay = false,
  pinResult = null,
) => ({
  success: true,
  requestId: toObjectIdString(request._id),
  serviceId: request.serviceId,
  serviceName: request.serviceName,
  status: request.status,
  amount: request.amount,
  currency: request.currency,
  ...(request.quantity > 1 ? { quantity: request.quantity } : {}),
  balance: request.balanceAfterDebit,
  reference: getServiceRequestReference(request),
  providerReference: request.providerReference || null,
  maskedInputs: displayServiceInputs(request.maskedInputs || {}),
  result:
    request.resultType === "pin"
      ? {
          type: "pin",
          title: "PIN ready",
          ...(request.result?.quantity !== undefined
            ? { quantity: request.result.quantity }
            : {}),
          ...(pinResult || {}),
        }
      : request.result || null,
  ...(replay ? { idempotentReplay: true } : {}),
});

export const buildRefundResponse = (request, replay = false) => ({
  success: false,
  error: {
    code: "PROVIDER_FAILED",
    message: "Provider request failed. Your wallet has been refunded.",
  },
  status: "refunded",
  requestId: toObjectIdString(request._id),
  reference: getServiceRequestReference(request),
  serviceId: request.serviceId,
  serviceName: request.serviceName,
  requestedAmount: request.amount,
  currency: request.currency,
  refunded: true,
  refundReference:
    request.refundReference ||
    `REFUND-${toObjectIdString(request._id)}`,
  ...(request.balanceAfterRefund !== undefined
    ? { balance: request.balanceAfterRefund }
    : {}),
  ...(replay ? { idempotentReplay: true } : {}),
});

const sanitizeProviderResult = (result, inputs, normalizedValues) => {
  const replacements = (inputs || [])
    .filter((field) => isSensitiveField(field) && normalizedValues[field.name])
    .map((field) => [
      normalizedValues[field.name],
      maskSensitiveValue(field, normalizedValues[field.name]),
    ]);

  const sanitizeString = (value) => {
    let output = redactString(value);
    replacements.forEach(([raw, masked]) => {
      if (!raw) return;
      output = output.split(raw).join(masked);
    });
    return output;
  };

  const walk = (value, depth = 0) => {
    if (depth > 8) return "[MaxDepth]";
    if (value === null || value === undefined) return value;
    if (typeof value === "string") return sanitizeString(value);
    if (typeof value === "number") {
      if (Number.isInteger(value) && /^\d{11}$/.test(String(value))) {
        return sanitizeString(String(value));
      }
      return value;
    }
    if (typeof value === "boolean") return value;
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) {
      return value.map((entry) => walk(entry, depth + 1));
    }
    if (typeof value === "object") {
      const safe = {};
      Object.entries(value).forEach(([key, entryValue]) => {
        safe[key] = walk(entryValue, depth + 1);
      });
      return safe;
    }
    return String(value);
  };

  return walk(result);
};

const handleExistingRequest = async ({
  db,
  userId,
  idempotencyKey,
  logger,
}) => {
  const existing = await db
    .collection("service_requests")
    .findOne({ userId, idempotencyKey });

  if (!existing) {
    throw conflict(
      "REQUEST_IN_PROGRESS",
      "A request with this idempotency key is already being processed. Please retry shortly.",
    );
  }

  if (existing.status === "pending") {
    if (!isAutoService(existing.serviceId)) {
      logger.info("Returning idempotent pending service request", {
        requestId: toObjectIdString(existing._id),
        serviceId: existing.serviceId,
      });
      return { outcome: "pending", replay: true, request: existing };
    }
    throw conflict(
      "REQUEST_IN_PROGRESS",
      "A request with this idempotency key is already in progress. Please retry shortly.",
    );
  }

  if (existing.status === "completed") {
    logger.info("Returning idempotent completed service result", {
      requestId: toObjectIdString(existing._id),
      serviceId: existing.serviceId,
    });
    return { outcome: "completed", replay: true, request: existing };
  }

  if (existing.status === "refunded") {
    return { outcome: "refunded", replay: true, request: existing };
  }

  throw conflict(
    "REQUEST_IN_PROGRESS",
    "A request with this idempotency key is already in progress. Please retry shortly.",
  );
};

export const refundFailedRequest = async ({
  db,
  client,
  logger,
  requestId,
  userId,
  userRole,
  service,
  amount,
  currency,
  allowedStatuses = ["pending", "processing"],
  reason,
  auditActorId = userId,
  auditActorRole = userRole,
  auditAction = "service.refunded",
}) => {
  try {
    return await runInTransaction(client, async (session) => {
      const now = new Date();
      const request = await db
        .collection("service_requests")
        .findOne({ _id: requestId }, { session });
      if (!request) {
        throw new Error("Service request not found during refund.");
      }
      if (request.status === "refunded") {
        return {
          request,
          refundReference: request.refundReference,
          balanceAfter: request.balanceAfterRefund,
          replay: true,
        };
      }

      const pendingUpdate = await db
        .collection("service_requests")
        .findOneAndUpdate(
          { _id: requestId, status: { $in: allowedStatuses } },
          {
            $set: {
              status: "refunded",
              error: {
                code: reason ? "ADMIN_REFUND" : "PROVIDER_FAILED",
                message: reason || "Provider request failed.",
              },
              refundedAmount:
                (Number(request.refundedAmount) || 0) + (Number(amount) || 0),
              refundedAt: now,
              updatedAt: now,
            },
          },
          { session, returnDocument: "after" },
        );

      if (!pendingUpdate) {
        const current = await db
          .collection("service_requests")
          .findOne({ _id: requestId }, { session });
        return {
          request: current,
          refundReference: current?.refundReference,
          balanceAfter: current?.balanceAfterRefund,
          replay: current?.status === "refunded",
        };
      }

      const refundReference = `REFUND-${requestId.toHexString()}`;
      const credit = await creditWallet({
        db,
        session,
        userId,
        amount,
        currency,
        idempotencyKey: `refund:${requestId.toHexString()}`,
        reference: refundReference,
        reason: "refund",
        serviceRequestId: requestId,
        metadata: { serviceId: service.id },
        now,
      });

      const refunded = await db
        .collection("service_requests")
        .findOneAndUpdate(
          { _id: requestId },
          {
            $set: {
              refundTransactionId: credit.transaction._id,
              refundReference,
              balanceAfterRefund: credit.balanceAfter,
              updatedAt: new Date(),
            },
          },
          { session, returnDocument: "after" },
        );

      await createRequestNotification({
        db,
        session,
        request: refunded,
        type: "refunded",
        createdAt: now,
      });

      await logAudit(
        db,
        {
          actorId: auditActorId,
          actorRole: auditActorRole,
          action: auditAction,
          resourceType: "service_request",
          resourceId: requestId,
          serviceId: service.id,
          amount,
          currency,
          status: "refunded",
          metadata: {
            refundTransactionId: toObjectIdString(credit.transaction._id),
            refundReference,
            debitTransactionId: toObjectIdString(request.debitTransactionId),
            ...(reason ? { reason } : {}),
          },
        },
        session,
      );

      return {
        request: refunded,
        refundTransaction: credit.transaction,
        refundReference,
        balanceAfter: credit.balanceAfter,
        replay: false,
      };
    });
  } catch (refundError) {
    logger.error("Automatic refund failed", {
      requestId: requestId.toHexString(),
      error: refundError,
    });
    throw new AppError(
      500,
      "REFUND_FAILED",
      "Provider request failed and the automatic refund could not be completed. Please contact support.",
    );
  }
};

const executeStockServiceRequest = async ({
  db,
  client,
  config,
  logger,
  emailAdapter,
  user,
  userId,
  service,
  amount,
  currency,
  quantity,
  unitPrice,
  maskedInputs,
  sensitiveHashes,
  requestId,
  reference,
  appUrl,
  idempotencyKey,
  now,
}) => {
  // Replays must return the original PINs even after stock has sold out, so
  // resolve an existing idempotent request before checking availability.
  const existingRequest = await db
    .collection("service_requests")
    .findOne({ userId, idempotencyKey });
  if (existingRequest) {
    return handleExistingRequest({
      db,
      userId,
      idempotencyKey,
      logger,
    });
  }

  let reservation;
  try {
    reservation = await runInTransaction(client, async (session) => {
      // Reserve all requested items first. If any item is unavailable the
      // transaction aborts before any wallet debit is attempted.
      const stockItems = await reserveStockItems({
        db,
        session,
        serviceId: service.id,
        requestId,
        quantity,
        now,
      });
      if (stockItems.length !== quantity) {
        throw conflict(
          "OUT_OF_STOCK",
          quantity > 1
            ? "Not enough PINs are available: this PIN is currently out of stock in the requested quantity. No charge was made."
            : "This PIN is currently out of stock. No charge was made.",
        );
      }

      const debit = await debitWallet({
        db,
        session,
        userId,
        amount,
        currency,
        idempotencyKey,
        reference: `DEBIT-${requestId.toHexString()}`,
        serviceRequestId: requestId,
        metadata: { serviceId: service.id, quantity },
        now,
      });

      const stockItemIds = stockItems.map((stockItem) => stockItem._id);
      const requestDoc = {
        _id: requestId,
        userId,
        serviceId: service.id,
        resultType: "pin",
        serviceName: service.name,
        category: service.category,
        amount,
        unitPrice,
        quantity,
        currency,
        reference,
        status: "completed",
        idempotencyKey,
        maskedInputs,
        sensitiveHashes,
        providerKey: service.providerKey,
        fulfilment: "stock",
        result: buildPinStockRequestResult({ items: stockItems }),
        stockItemId: stockItemIds[0],
        ...(quantity > 1 ? { stockItemIds } : {}),
        debitTransactionId: debit.transaction._id,
        balanceAfterDebit: debit.balanceAfter,
        createdAt: now,
        completedAt: now,
        updatedAt: now,
      };

      await db
        .collection("service_requests")
        .insertOne(requestDoc, { session });

      await logAudit(
        db,
        {
          actorId: userId,
          actorRole: user.role,
          action: "service.completed",
          resourceType: "service_request",
          resourceId: requestId,
          serviceId: service.id,
          amount,
          currency,
          status: "completed",
          metadata: {
            fulfilment: "stock",
            quantity,
            stockItemId: toObjectIdString(stockItemIds[0]),
            ...(quantity > 1
              ? {
                  stockItemIds: stockItemIds.map(toObjectIdString),
                }
              : {}),
            debitTransactionId: toObjectIdString(debit.transaction._id),
            reference,
            idempotencyKey,
          },
        },
        session,
      );

      const available = await db
        .collection("pin_stock")
        .countDocuments(
          { serviceId: service.id, status: "available" },
          { session },
        );
      await notifyLowStock({
        db,
        session,
        config,
        serviceId: service.id,
        serviceName: service.name,
        availableCount: available,
        now,
      });

      return { requestDoc, debit, stockItems };
    });
  } catch (error) {
    if (isDuplicateKeyError(error) || error?.code === "OUT_OF_STOCK") {
      const raced = await db
        .collection("service_requests")
        .findOne({ userId, idempotencyKey });
      if (raced) {
        return handleExistingRequest({
          db,
          userId,
          idempotencyKey,
          logger,
        });
      }
    }
    throw error;
  }

  if (emailAdapter && user.email) {
    await sendEmailSafely({
      emailAdapter,
      logger,
      type: "request_completed",
      to: user.email,
      message: buildRequestCompletedEmail({
        name: user.name,
        serviceName: service.name,
        reference,
        appUrl,
      }),
      metadata: { requestId: requestId.toHexString() },
    });
  }

  return {
    outcome: "completed",
    replay: false,
    request: reservation.requestDoc,
  };
};

export const executeServiceRequest = async ({
  db,
  client,
  config,
  logger,
  providerAdapter,
  emailAdapter,
  user,
  service,
  inputs,
  idempotencyKey,
  quantity: rawQuantity,
}) => {
  const userId = toObjectId(user.id);
  if (!userId) {
    throw badRequest("INVALID_USER", "Invalid authenticated user.");
  }

  const userRecord = await db
    .collection("users")
    .findOne({ _id: userId }, { projection: { emailVerified: 1 } });
  if (!userRecord) {
    throw badRequest("INVALID_USER", "Invalid authenticated user.");
  }
  if (!userRecord.emailVerified) {
    throw forbidden(
      "EMAIL_VERIFICATION_REQUIRED",
      "Verify your email before spending from your wallet.",
    );
  }

  const { errors, normalized } = validateServiceInputs(service.inputs, inputs);
  if (Object.keys(errors).length > 0) {
    throw unprocessable(
      "VALIDATION_ERROR",
      "Please check the submitted details.",
      { fields: errors },
    );
  }

  const quantity = isStockService(service.id)
    ? parsePinPurchaseQuantity(rawQuantity)
    : 1;
  if (!quantity) {
    throw unprocessable(
      "VALIDATION_ERROR",
      "Please check the submitted details.",
      {
        fields: {
          quantity: `Quantity must be a whole number between 1 and ${MAX_PIN_PURCHASE_QUANTITY}.`,
        },
      },
    );
  }

  const unitPrice = service.price;
  const amount = unitPrice * quantity;
  const currency = service.currency || "NGN";
  const maskedInputs = maskServiceInputs(
    service.inputs,
    normalized,
    config.fieldEncryptionKey,
  );
  const sensitiveHashes = hashServiceInputs(
    service.inputs,
    normalized,
    config.identifierHashSecret,
  );
  const requestId = new ObjectId();
  const reference = createServiceRequestReference(requestId);
  const appUrl = config.email?.appUrl || config.appUrl || "http://localhost:3000";
  const now = new Date();

  if (isStockService(service.id)) {
    return executeStockServiceRequest({
      db,
      client,
      config,
      logger,
      emailAdapter,
      user,
      userId,
      service,
      amount,
      currency,
      quantity,
      unitPrice,
      maskedInputs,
      sensitiveHashes,
      requestId,
      reference,
      appUrl,
      idempotencyKey,
      now,
    });
  }

  let reservation;
  try {
    reservation = await runInTransaction(client, async (session) => {
      const requestDoc = {
        _id: requestId,
        userId,
        serviceId: service.id,
        resultType: service.resultType || null,
        serviceName: service.name,
        category: service.category,
        amount,
        currency,
        reference,
        status: "pending",
        idempotencyKey,
        maskedInputs,
        sensitiveHashes,
        providerKey: service.providerKey,
        fulfilment: getServiceFulfilment(service.id),
        createdAt: now,
        updatedAt: now,
      };

      await db
        .collection("service_requests")
        .insertOne(requestDoc, { session });

      const debit = await debitWallet({
        db,
        session,
        userId,
        amount,
        currency,
        idempotencyKey,
        reference: `DEBIT-${requestId.toHexString()}`,
        serviceRequestId: requestId,
        metadata: { serviceId: service.id },
        now,
      });

      await db.collection("service_requests").updateOne(
        { _id: requestId },
        {
          $set: {
            debitTransactionId: debit.transaction._id,
            balanceAfterDebit: debit.balanceAfter,
            updatedAt: now,
          },
        },
        { session },
      );

      await logAudit(
        db,
        {
          actorId: userId,
          actorRole: user.role,
          action: "service.requested",
          resourceType: "service_request",
          resourceId: requestId,
          serviceId: service.id,
          amount,
          currency,
          status: "pending",
          metadata: {
            idempotencyKey,
            reference,
            debitTransactionId: toObjectIdString(debit.transaction._id),
          },
        },
        session,
      );

      return {
        requestDoc: {
          ...requestDoc,
          debitTransactionId: debit.transaction._id,
          balanceAfterDebit: debit.balanceAfter,
        },
        debit,
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return handleExistingRequest({
        db,
        userId,
        idempotencyKey,
        logger,
      });
    }
    throw error;
  }

  // Manual services (anything outside AUTO_SERVICE_IDS) never call a provider
  // or mock adapter at submit time. The request stays pending after the wallet
  // debit until staff/admin completes it or rejects it with an automatic refund.
  if (!isAutoService(service.id)) {
    return {
      outcome: "pending",
      replay: false,
      request: {
        ...reservation.requestDoc,
        status: "pending",
      },
    };
  }

  let providerResult;
  try {
    providerResult = await executeProviderOperation(
      service.providerKey,
      normalized,
      {
        mode: config.providerMode,
        adapterOverride: providerAdapter,
      },
    );
    if (!providerResult || providerResult.success === false) {
      throw new Error("Provider returned an unsuccessful response.");
    }
  } catch (providerError) {
    logger.warn("Provider request failed; wallet refund initiated", {
      requestId: requestId.toHexString(),
      serviceId: service.id,
      error: providerError,
    });
    const refund = await refundFailedRequest({
      db,
      client,
      logger,
      requestId,
      userId,
      userRole: user.role,
      service,
      amount,
      currency,
    });
    if (emailAdapter && user.email) {
      await sendEmailSafely({
        emailAdapter,
        logger,
        type: "request_failed",
        to: user.email,
        message: buildRequestFailedEmail({
          name: user.name,
          serviceName: service.name,
          reference,
          refundReference: refund.refundReference,
          appUrl,
        }),
        metadata: { requestId: requestId.toHexString() },
      });
    }
    return { outcome: "refunded", replay: false, request: refund.request };
  }

  const safeResult = sanitizeProviderResult(
    providerResult,
    service.inputs,
    normalized,
  );
  const rawReference =
    providerResult.providerReference || providerResult.reference || "";
  const providerReference = rawReference
    ? redactString(String(rawReference)).slice(0, 200)
    : `PROV-${requestId.toHexString()}`;

  const completedAt = new Date();
  const completed = await runInTransaction(client, async (session) => {
    const updated = await db
      .collection("service_requests")
      .findOneAndUpdate(
        { _id: requestId, status: "pending" },
        {
          $set: {
            status: "completed",
            result: safeResult,
            providerReference,
            completedAt,
            updatedAt: completedAt,
          },
        },
        { session, returnDocument: "after" },
      );

    if (updated) {
      await logAudit(
        db,
        {
          actorId: userId,
          actorRole: user.role,
          action: "service.completed",
          resourceType: "service_request",
          resourceId: requestId,
          serviceId: service.id,
          amount,
          currency,
          status: "completed",
          metadata: {
            providerReference,
            mock: Boolean(safeResult?.mock),
            debitTransactionId: toObjectIdString(
              reservation.debit.transaction._id,
            ),
          },
        },
        session,
      );
    }

    return updated;
  });

  if (emailAdapter && user.email) {
    await sendEmailSafely({
      emailAdapter,
      logger,
      type: "request_completed",
      to: user.email,
      message: buildRequestCompletedEmail({
        name: user.name,
        serviceName: service.name,
        reference,
        appUrl,
      }),
      metadata: { requestId: requestId.toHexString() },
    });
  }

  return {
    outcome: "completed",
    replay: false,
    request:
      completed || {
        ...reservation.requestDoc,
        status: "completed",
        result: safeResult,
        providerReference,
      },
  };
};
