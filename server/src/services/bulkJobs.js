import { ObjectId } from "mongodb";
import fs from "node:fs";
import path from "node:path";

import { getBulkServiceDefinition } from "../../../shared/bulkServices.mjs";
import { runInTransaction } from "../db/mongo.js";
import { UPLOAD_ROOT } from "./formUploads.js";
import { logAudit } from "./audit.js";
import { debitWallet } from "./ledger.js";
import {
  badRequest,
  conflict,
  forbidden,
  isDuplicateKeyError,
  notFound,
  unprocessable,
} from "../utils/errors.js";
import {
  decryptValue,
  encryptValue,
  maskIdentifier,
} from "../utils/encryption.js";
import { hashSensitiveValue } from "../utils/hash.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";
import {
  DOWNLOAD_LINK_TTL_MS,
  createDownloadSignature,
  validateDownloadExpiry,
  verifyDownloadSignature,
} from "../utils/downloadSignature.js";

export const BULK_FAILED_STATUSES = Object.freeze([
  "rejected",
  "refunded",
  "failed",
  "cancelled",
]);

export const BULK_PROCESSING_STATUSES = Object.freeze(["pending", "processing"]);

const TRACKING_ID_FIELD = Object.freeze({
  name: "trackingId",
  label: "Tracking ID",
  sensitive: true,
  validation: "trackingId",
});

const DEFAULT_RESULT_FIELDS = Object.freeze([
  Object.freeze({
    key: "name",
    label: "Name",
    optional: true,
    sensitive: true,
    kind: "name",
  }),
  Object.freeze({
    key: "nin",
    label: "NIN",
    optional: true,
    sensitive: true,
    kind: "nin",
  }),
]);

const normalizeResultFields = (fields) =>
  (Array.isArray(fields) && fields.length > 0 ? fields : DEFAULT_RESULT_FIELDS).map(
    (field) => ({
      key: String(field.key),
      label: String(field.label || field.key),
      optional: field.optional !== false,
      sensitive: field.sensitive !== false,
      kind: String(field.kind || "text"),
    }),
  );

export const getBulkServiceConfig = (service) => {
  const bulk = service?.bulk;
  if (!bulk || bulk.enabled === false) return null;
  const pattern = bulk.trackingIdPattern || bulk.inputPattern;
  if (typeof pattern !== "string" || !pattern) return null;
  const definition = getBulkServiceDefinition(service?.id);
  const inputKey = String(
    bulk.inputKey || definition?.inputKey || "trackingId",
  );
  const inputLabel = String(
    bulk.inputLabel || definition?.inputLabel || "Tracking ID",
  );
  const ui = definition?.ui || {};
  return {
    maxIdsPerSubmission: Math.min(
      Math.max(Number(bulk.maxIdsPerSubmission) || 100, 1),
      500,
    ),
    trackingIdPattern: pattern,
    inputPattern: pattern,
    slipFee: Math.max(0, Math.floor(Number(bulk.slipFee) || 0)),
    inputKey,
    inputLabel,
    inputColumnLabel: String(
      bulk.inputColumnLabel || definition?.inputColumnLabel || inputLabel,
    ),
    inputNoun: String(bulk.inputNoun || ui.singular || inputLabel.toLowerCase()),
    inputPlural: String(
      bulk.inputPlural || ui.plural || `${inputLabel.toLowerCase()}s`,
    ),
    columns: Array.isArray(bulk.columns)
      ? [...bulk.columns]
      : [...(definition?.columns || [])],
    columnLabels: {
      ...(definition?.columnLabels || {}),
      ...(bulk.columnLabels || {}),
    },
    csvModes: Array.isArray(bulk.csvModes)
      ? [...bulk.csvModes]
      : [...(definition?.csvModes || ["all"])],
    copySuccessful: Boolean(bulk.copySuccessful ?? definition?.copySuccessful),
    requiresSlip:
      bulk.requiresSlip !== undefined
        ? bulk.requiresSlip !== false
        : definition?.requiresSlip !== false,
    requiresDateOfBirth: Boolean(
      bulk.requiresDateOfBirth ?? definition?.requiresDateOfBirth,
    ),
    requiresMessage: Boolean(
      bulk.requiresMessage ?? definition?.requiresMessage,
    ),
    completionTitle: String(
      bulk.completionTitle || definition?.completionTitle || `${service.name} completed`,
    ),
    resultFields: normalizeResultFields(
      bulk.resultFields || definition?.resultFields,
    ),
  };
};

export const serializeBulkServiceConfig = (bulkConfig) => ({
  enabled: true,
  maxIdsPerSubmission: bulkConfig.maxIdsPerSubmission,
  trackingIdPattern: bulkConfig.trackingIdPattern,
  slipFee: bulkConfig.slipFee,
  inputKey: bulkConfig.inputKey,
  inputLabel: bulkConfig.inputLabel,
  inputColumnLabel: bulkConfig.inputColumnLabel,
  columns: bulkConfig.columns,
  columnLabels: bulkConfig.columnLabels,
  csvModes: bulkConfig.csvModes,
  copySuccessful: bulkConfig.copySuccessful,
  requiresSlip: bulkConfig.requiresSlip,
  requiresDateOfBirth: bulkConfig.requiresDateOfBirth,
  requiresMessage: bulkConfig.requiresMessage,
  resultFields: bulkConfig.resultFields,
});

export const getBulkService = (catalogue, serviceId) => {
  const service =
    typeof catalogue?.getServiceById === "function"
      ? catalogue.getServiceById(serviceId)
      : (catalogue?.services || []).find((entry) => entry.id === serviceId) ||
        null;
  if (!service) return null;
  const config = getBulkServiceConfig(service);
  if (!config) return null;
  return { service, config };
};

export const getSlipFeeForService = async (db, service) => {
  const fallback = getBulkServiceConfig(service)?.slipFee ?? 0;
  if (!service?.id) return fallback;
  const settings = await db
    .collection("service_settings")
    .findOne({ _id: service.id });
  if (!settings) return fallback;
  const fee = Number(settings.slipFee);
  return Number.isFinite(fee) && fee >= 0 ? Math.floor(fee) : fallback;
};

export const setSlipFeeForService = async ({
  db,
  serviceId,
  slipFee,
  actorId,
  actorRole,
}) => {
  const now = new Date();
  await db.collection("service_settings").updateOne(
    { _id: serviceId },
    {
      $set: {
        serviceId,
        slipFee,
        updatedAt: now,
        updatedBy: toObjectId(actorId),
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true },
  );
  await logAudit(db, {
    actorId,
    actorRole,
    action: "admin.bulk_job.slip_fee_updated",
    resourceType: "service",
    resourceId: serviceId,
    serviceId,
    metadata: { slipFee },
  });
  return { serviceId, slipFee };
};

/**
 * Parse pasted tracking IDs (comma, semicolon, whitespace, or newline
 * separated, or an array) into a de-duplicated ordered list. Validation is
 * performed against the single trackingIdPattern config value.
 */
export const parseAndValidateTrackingIds = (input, bulkConfig) => {
  const rawList = Array.isArray(input)
    ? input.flatMap((entry) =>
        typeof entry === "string" ? entry.split(/[\s,;]+/) : [entry],
      )
    : typeof input === "string"
      ? input.split(/[\s,;]+/)
      : [];

  const values = rawList
    .map((entry) => (entry === null || entry === undefined ? "" : String(entry).trim()))
    .filter(Boolean);

  const seen = new Set();
  const unique = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      unique.push(value);
    }
  }

  const inputNoun = bulkConfig.inputNoun || "tracking ID";
  const inputPlural = bulkConfig.inputPlural || "tracking IDs";
  const uniqueUnit =
    (bulkConfig.inputKey || "trackingId") === "trackingId"
      ? "IDs"
      : inputPlural;

  if (unique.length === 0) {
    return {
      values: [],
      errors: { trackingIds: `Paste at least one ${inputNoun}.` },
    };
  }
  if (unique.length > bulkConfig.maxIdsPerSubmission) {
    return {
      values: unique,
      errors: {
        trackingIds: `You can submit at most ${bulkConfig.maxIdsPerSubmission} ${inputPlural} per request. You pasted ${unique.length} unique ${uniqueUnit}.`,
      },
      tooMany: true,
    };
  }

  const regex = new RegExp(bulkConfig.trackingIdPattern);
  const invalid = unique.filter((value) => !regex.test(value));
  if (invalid.length > 0) {
    return {
      values: unique,
      errors: {
        trackingIds: `${invalid.length} ${inputNoun}${
          invalid.length === 1 ? " is" : "s are"
        } invalid. Use the format ${bulkConfig.trackingIdPattern}.`,
      },
      invalidCount: invalid.length,
    };
  }

  return { values: unique, errors: {} };
};

const hashTrackingId = (trackingId, config) =>
  hashSensitiveValue(trackingId, config.identifierHashSecret);

const trackingIdFilter = (trackingId, config) => ({
  trackingIdHash: hashTrackingId(trackingId, config),
});

export const buildBulkSlipDownloadUrl = ({ job, config, baseUrl = "" }) => {
  const expiry = String(Date.now() + DOWNLOAD_LINK_TTL_MS);
  const filename = `bulk-slip:${toObjectIdString(job._id)}`;
  const signature = createDownloadSignature({
    filename,
    userId: toObjectIdString(job.userId),
    expiry,
    secret: config.jwt.accessSecret,
  });
  return `${baseUrl}/api/bulk-jobs/${toObjectIdString(job._id)}/slip-file?exp=${expiry}&sig=${signature}`;
};

export const verifyBulkSlipSignature = ({ job, expiry, signature, config }) => {
  const expiryError = validateDownloadExpiry(expiry);
  if (expiryError) return expiryError;
  const filename = `bulk-slip:${toObjectIdString(job._id)}`;
  return verifyDownloadSignature({
    signature,
    filename,
    userId: toObjectIdString(job.userId),
    expiry,
    secret: config.jwt.accessSecret,
  })
    ? null
    : "INVALID_SIGNATURE";
};

export const resolveSlipFilePath = (fileReference) => {
  const filename = String(fileReference || "").match(
    /^\/api\/downloads\/([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\.(?:pdf|jpg|png))$/i,
  )?.[1];
  if (!filename) return null;
  const baseDir = path.resolve(UPLOAD_ROOT);
  const resolved = path.resolve(baseDir, filename);
  const relative = path.relative(baseDir, resolved);
  if (
    !relative ||
    relative.startsWith(`..${path.sep}`) ||
    relative === ".." ||
    path.isAbsolute(relative)
  ) {
    return null;
  }
  return resolved;
};

export const BULK_SENSITIVE_RESULT_KEYS = Object.freeze([
  "name",
  "nin",
  "firstName",
  "lastName",
  "dateOfBirth",
  "oldTrackingId",
]);

const maskStoredBulkResultValue = (value) => {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "object") return value.masked || "[REDACTED]";
  const text = String(value);
  return text.includes("*") ? text : maskIdentifier(text);
};

export const maskedBulkResultField = (job, key) =>
  maskStoredBulkResultValue(job?.result?.[key]) || "";

const serializeBulkResult = (result) => {
  if (!result || typeof result !== "object") return null;
  const output = {};
  if (result.title) output.title = String(result.title);
  if (result.message) output.message = String(result.message);
  if (Array.isArray(result.details)) output.details = result.details;
  for (const key of BULK_SENSITIVE_RESULT_KEYS) {
    const masked = maskStoredBulkResultValue(result?.[key]);
    if (masked !== undefined) output[key] = masked;
  }
  return output;
};

const resolveStoredInputKey = (doc) => {
  if (doc?.bulk?.inputKey) return doc.bulk.inputKey;
  const maskedInputs = doc?.maskedInputs || {};
  const keys = Object.keys(maskedInputs);
  if (keys.includes("trackingId")) return "trackingId";
  return keys[0] || "trackingId";
};

export const resolveBulkJobInputKey = resolveStoredInputKey;

const storedInputMasked = (doc, inputKey) => {
  const stored = doc?.maskedInputs?.[inputKey];
  if (typeof stored === "string") return stored;
  if (stored?.masked) return stored.masked;
  if (doc?.bulk?.inputMasked) return doc.bulk.inputMasked;
  if (doc?.bulk?.trackingIdMasked) return doc.bulk.trackingIdMasked;
  return "[REDACTED]";
};

export const getMaskedBulkJobInput = (job) =>
  storedInputMasked(job, resolveStoredInputKey(job));

export const serializeBulkJob = (doc, { slipFee } = {}) => {
  const jobId = toObjectIdString(doc._id);
  const status = doc.status;
  const inputKey = resolveStoredInputKey(doc);
  const inputMasked = storedInputMasked(doc, inputKey);
  const trackingIdMasked = inputMasked;
  const storedSlipFee = Number(doc.slipFee);
  const hasStoredFee = Number.isFinite(storedSlipFee);
  const hasCurrentFee =
    slipFee !== undefined && slipFee !== null && Number.isFinite(Number(slipFee));
  // Once charged, the fee is fixed for that job. Before it is charged, show
  // the current admin-configured fee when the caller supplied it.
  const effectiveSlipFee = doc.slipFeeChargedAt
    ? hasStoredFee
      ? storedSlipFee
      : hasCurrentFee
        ? Number(slipFee)
        : 0
    : hasCurrentFee
      ? Number(slipFee)
      : hasStoredFee
        ? storedSlipFee
        : 0;
  const hasSlip = Boolean(doc.fileReference);
  const completed = status === "completed";

  return {
    id: jobId,
    requestId: jobId,
    reference: doc.reference || (jobId ? `SRV-${jobId.toUpperCase()}` : null),
    serviceId: doc.serviceId,
    serviceName: doc.serviceName,
    isBulkJob: true,
    requestType: "bulk_job",
    status,
    inputKey,
    inputMasked,
    maskedInput: inputMasked,
    ...(inputKey === "trackingId"
      ? {
          trackingIdMasked,
          maskedTrackingId: trackingIdMasked,
        }
      : {}),
    ...(inputKey === "nin" ? { ninMasked: inputMasked } : {}),
    maskedInputs: { [inputKey]: inputMasked },
    amount: doc.amount,
    currency: doc.currency || "NGN",
    message:
      doc.rejectionReason ||
      doc.error?.message ||
      doc.note ||
      (!completed ? null : doc.result?.message || null),
    rejectionReason: doc.rejectionReason || null,
    refundReference: doc.refundReference || null,
    result: serializeBulkResult(doc.result),
    hasSlip,
    slipAvailable: completed && hasSlip,
    slipFee: effectiveSlipFee,
    slipFeeCharged: Boolean(doc.slipFeeChargedAt),
    slipFeeChargedAt: doc.slipFeeChargedAt || null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    claimedAt: doc.claimedAt || null,
    completedAt: doc.completedAt || null,
    rejectedAt: doc.rejectedAt || null,
  };
};

const serializeSubmission = (submission, jobs, { replay = false } = {}) => {
  const serializedJobs = jobs.map((job) => serializeBulkJob(job));
  return {
    success: true,
    submissionId: toObjectIdString(submission._id),
    serviceId: submission.serviceId,
    serviceName: jobServiceName(jobs, submission),
    count: submission.count,
    unitPrice: submission.unitPrice,
    total: submission.total,
    currency: submission.currency || "NGN",
    balance:
      jobs.length > 0 && jobs[jobs.length - 1].balanceAfterDebit !== undefined
        ? jobs[jobs.length - 1].balanceAfterDebit
        : undefined,
    jobs: serializedJobs,
    ...(replay ? { idempotentReplay: true } : {}),
  };
};

const jobServiceName = (jobs, submission) =>
  jobs[0]?.serviceName || submission.serviceName || null;

const loadSubmissionJobs = async (db, submission) => {
  const jobIds = (submission.jobIds || []).map(toObjectId).filter(Boolean);
  if (jobIds.length === 0) return [];
  const docs = await db
    .collection("service_requests")
    .find({ _id: { $in: jobIds } })
    .toArray();
  const byId = new Map(docs.map((doc) => [toObjectIdString(doc._id), doc]));
  return jobIds.map((id) => byId.get(toObjectIdString(id))).filter(Boolean);
};

const findExistingSubmission = async ({ db, userId, idempotencyKey }) =>
  db.collection("bulk_submissions").findOne({ userId, idempotencyKey });

export const submitBulkJobs = async ({
  db,
  client,
  config,
  logger,
  user,
  service,
  bulkConfig,
  trackingIdsInput,
  idempotencyKey,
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

  const existing = await findExistingSubmission({
    db,
    userId,
    idempotencyKey,
  });
  if (existing) {
    if (existing.serviceId !== service.id) {
      throw conflict(
        "IDEMPOTENCY_KEY_CONFLICT",
        "This Idempotency-Key was already used for a different service.",
      );
    }
    const jobs = await loadSubmissionJobs(db, existing);
    return {
      replay: true,
      submission: existing,
      jobs,
      response: serializeSubmission(existing, jobs, { replay: true }),
    };
  }

  const { values, errors, invalidCount } = parseAndValidateTrackingIds(
    trackingIdsInput,
    bulkConfig,
  );
  if (Object.keys(errors).length > 0) {
    throw unprocessable(
      "VALIDATION_ERROR",
      `Please check the ${bulkConfig.inputPlural || "tracking IDs"}.`,
      {
        fields: errors,
        ...(invalidCount !== undefined ? { invalidCount } : {}),
        maxIdsPerSubmission: bulkConfig.maxIdsPerSubmission,
      },
    );
  }

  const unitPrice = Number(service.price);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    throw conflict("INVALID_SERVICE_PRICE", "This service price is not configured.");
  }
  const total = unitPrice * values.length;
  const currency = service.currency || "NGN";
  const now = new Date();
  const submissionId = new ObjectId();
  const submissionReference = `BULK-${submissionId.toHexString().toUpperCase()}`;

  const inputKey = bulkConfig.inputKey || "trackingId";
  const preparedJobs = values.map((trackingId, index) => {
    const jobId = new ObjectId();
    const trackingIdHash = hashTrackingId(trackingId, config);
    const masked = maskIdentifier(trackingId);
    return {
      _id: jobId,
      index,
      trackingIdHash,
      masked,
      reference: `SRV-${jobId.toHexString().toUpperCase()}`,
      encrypted: encryptValue(trackingId, config.fieldEncryptionKey),
    };
  });

  let inserted;
  try {
    inserted = await runInTransaction(client, async (session) => {
      const submissionDoc = {
        _id: submissionId,
        userId,
        serviceId: service.id,
        serviceName: service.name,
        idempotencyKey,
        reference: submissionReference,
        count: values.length,
        unitPrice,
        total,
        currency,
        inputKey,
        jobIds: preparedJobs.map((job) => job._id),
        trackingIdHashes: preparedJobs.map((job) => job.trackingIdHash),
        inputHashes: preparedJobs.map((job) => job.trackingIdHash),
        createdAt: now,
        updatedAt: now,
      };
      await db
        .collection("bulk_submissions")
        .insertOne(submissionDoc, { session });

      const createdJobs = [];
      for (const prepared of preparedJobs) {
        const { _id: jobId, index, trackingIdHash, masked, reference, encrypted } =
          prepared;
        const jobDoc = {
          _id: jobId,
          userId,
          serviceId: service.id,
          serviceName: service.name,
          category: service.category,
          resultType: service.resultType || null,
          amount: unitPrice,
          currency,
          reference,
          status: "pending",
          idempotencyKey: `bulk:${submissionId.toHexString()}:${index}`,
          requestType: "bulk_job",
          bulk: {
            submissionId,
            submissionReference,
            inputKey,
            inputMasked: masked,
            inputHash: trackingIdHash,
            ...(inputKey === "trackingId"
              ? { trackingIdMasked: masked, trackingIdHash }
              : {}),
            position: index,
          },
          inputHash: trackingIdHash,
          trackingIdHash,
          maskedInputs: {
            [inputKey]: {
              encrypted: true,
              masked,
              ...encrypted,
            },
          },
          sensitiveHashes: { [inputKey]: trackingIdHash },
          providerKey: service.providerKey,
          fulfilment: "manual",
          slipFee: bulkConfig.slipFee,
          createdAt: now,
          updatedAt: now,
        };

        await db
          .collection("service_requests")
          .insertOne(jobDoc, { session });

        const debit = await debitWallet({
          db,
          session,
          userId,
          amount: unitPrice,
          currency,
          idempotencyKey: `bulk-debit:${submissionId.toHexString()}:${index}`,
          reference: `DEBIT-${jobId.toHexString().toUpperCase()}`,
          serviceRequestId: jobId,
          metadata: {
            serviceId: service.id,
            bulkSubmissionId: submissionId.toHexString(),
            trackingIdHash,
          },
          now,
        });

        await db.collection("service_requests").updateOne(
          { _id: jobId },
          {
            $set: {
              debitTransactionId: debit.transaction._id,
              balanceAfterDebit: debit.balanceAfter,
              updatedAt: now,
            },
          },
          { session },
        );

        const saved = {
          ...jobDoc,
          debitTransactionId: debit.transaction._id,
          balanceAfterDebit: debit.balanceAfter,
        };
        createdJobs.push(saved);

        await logAudit(
          db,
          {
            actorId: userId,
            actorRole: user.role,
            action: "service.requested",
            resourceType: "service_request",
            resourceId: jobId,
            serviceId: service.id,
            amount: unitPrice,
            currency,
            status: "pending",
            metadata: {
              idempotencyKey: `bulk:${submissionId.toHexString()}:${index}`,
              reference,
              bulkSubmissionId: submissionId.toHexString(),
              trackingIdHash,
              debitTransactionId: toObjectIdString(debit.transaction._id),
            },
          },
          session,
        );
      }

      await logAudit(
        db,
        {
          actorId: userId,
          actorRole: user.role,
          action: "bulk_jobs.submitted",
          resourceType: "bulk_submission",
          resourceId: submissionId,
          serviceId: service.id,
          amount: total,
          currency,
          status: "pending",
          metadata: {
            idempotencyKey,
            count: values.length,
            unitPrice,
            total,
            reference: submissionReference,
          },
        },
        session,
      );

      return { submissionDoc, createdJobs };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const raced = await findExistingSubmission({
        db,
        userId,
        idempotencyKey,
      });
      if (raced) {
        const jobs = await loadSubmissionJobs(db, raced);
        return {
          replay: true,
          submission: raced,
          jobs,
          response: serializeSubmission(raced, jobs, { replay: true }),
        };
      }
      throw conflict(
        "REQUEST_IN_PROGRESS",
        "A bulk submission with this idempotency key is already being processed. Please retry shortly.",
      );
    }
    logger.warn("Bulk job submission failed", {
      serviceId: service.id,
      userId: toObjectIdString(userId),
      error: error?.message || "unknown error",
    });
    throw error;
  }

  return {
    replay: false,
    submission: inserted.submissionDoc,
    jobs: inserted.createdJobs,
    response: serializeSubmission(inserted.submissionDoc, inserted.createdJobs),
  };
};

const buildOwnerFilter = ({ userId, serviceId }) => {
  const filter = { userId, requestType: "bulk_job" };
  if (serviceId) filter.serviceId = serviceId;
  return filter;
};

const buildStatusMatch = (status) => {
  if (!status) return undefined;
  if (status === "failed") return { $in: [...BULK_FAILED_STATUSES] };
  if (status === "processing") return { $in: [...BULK_PROCESSING_STATUSES] };
  return status;
};

const SORT_FIELDS = {
  createdAt: "createdAt",
  updatedAt: "updatedAt",
  status: "status",
  amount: "amount",
};

export const buildBulkListFilter = ({
  userId,
  serviceId,
  status,
  search,
  config,
}) => {
  const base = buildOwnerFilter({ userId, serviceId });
  const clauses = [base];
  const statusMatch = buildStatusMatch(status);
  if (statusMatch) clauses.push({ status: statusMatch });
  if (search && String(search).trim()) {
    const trimmed = String(search).trim();
    const hash = hashTrackingId(trimmed, config);
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    clauses.push({
      $or: [
        { inputHash: hash },
        { trackingIdHash: hash },
        { reference: new RegExp(escaped, "i") },
        { providerReference: new RegExp(escaped, "i") },
        { refundReference: new RegExp(escaped, "i") },
      ],
    });
  }
  return clauses.length === 1 ? clauses[0] : { $and: clauses };
};

export const getBulkJobStats = async ({ db, userId, serviceId }) => {
  const base = buildOwnerFilter({ userId, serviceId });
  const [total, pending, inProgress, completed, failed, latestCompleted] =
    await Promise.all([
      db.collection("service_requests").countDocuments(base),
      db
        .collection("service_requests")
        .countDocuments({ ...base, status: "pending" }),
      db
        .collection("service_requests")
        .countDocuments({ ...base, status: "processing" }),
      db
        .collection("service_requests")
        .countDocuments({ ...base, status: "completed" }),
      db.collection("service_requests").countDocuments({
        ...base,
        status: { $in: [...BULK_FAILED_STATUSES] },
      }),
      db
        .collection("service_requests")
        .findOne(
          { ...base, status: "completed" },
          {
            sort: { completedAt: -1, updatedAt: -1, _id: -1 },
            projection: { completedAt: 1, updatedAt: 1 },
          },
        ),
    ]);
  const successRate =
    total > 0 ? Math.round((completed / total) * 1000) / 10 : 0;
  const lastValidationAt =
    latestCompleted?.completedAt || latestCompleted?.updatedAt || null;
  return {
    total,
    pending,
    inProgress,
    processing: pending + inProgress,
    completed,
    successful: completed,
    failed,
    successRate,
    lastValidationAt,
    lastCompletedAt: lastValidationAt,
  };
};

export const listBulkJobs = async ({
  db,
  config,
  userId,
  serviceId,
  status,
  search,
  page = 1,
  limit = 20,
  sort = "createdAt",
  order = "desc",
  slipFee = 0,
}) => {
  const filter = buildBulkListFilter({
    userId,
    serviceId,
    status,
    search,
    config,
  });
  const sortField = SORT_FIELDS[sort] || "createdAt";
  const sortDirection = order === "asc" ? 1 : -1;
  const safePage = Math.min(Math.max(Number(page) || 1, 1), 1_000_000);
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);

  const [total, docs, stats] = await Promise.all([
    db.collection("service_requests").countDocuments(filter),
    db
      .collection("service_requests")
      .find(filter)
      .sort({ [sortField]: sortDirection, _id: sortDirection })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .toArray(),
    getBulkJobStats({ db, userId, serviceId }),
  ]);

  return {
    jobs: docs.map((doc) => serializeBulkJob(doc, { slipFee })),
    stats,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
};

export const findOwnedBulkJob = async ({ db, userId, jobId }) => {
  const id = toObjectId(jobId);
  if (!id) throw badRequest("INVALID_JOB_ID", "Invalid job ID.");
  const job = await db.collection("service_requests").findOne({
    _id: id,
    requestType: "bulk_job",
  });
  if (!job) {
    throw notFound("JOB_NOT_FOUND", "Bulk job not found.");
  }
  if (toObjectIdString(job.userId) !== toObjectIdString(userId)) {
    throw forbidden("FORBIDDEN", "You do not have access to this bulk job.");
  }
  return job;
};

export const checkBulkJobStatus = async ({
  db,
  config,
  userId,
  serviceId,
  trackingId,
  bulkConfig,
  slipFee = 0,
}) => {
  const trimmed = String(trackingId ?? "").trim();
  const inputNoun = bulkConfig?.inputNoun || "tracking ID";
  const inputLabel = bulkConfig?.inputLabel || "Tracking ID";
  const article = inputNoun === "input" ? "an" : "a";
  if (!trimmed) {
    throw unprocessable(
      "VALIDATION_ERROR",
      `Enter ${article} ${inputNoun}.`,
      {
        fields: { trackingId: `${inputLabel} is required.` },
      },
    );
  }
  const filter = {
    userId,
    requestType: "bulk_job",
    $or: [{ inputHash: hashTrackingId(trimmed, config) }, trackingIdFilter(trimmed, config)],
  };
  if (serviceId) filter.serviceId = serviceId;
  const job = await db.collection("service_requests").findOne(filter);
  if (!job) {
    throw notFound(
      "JOB_NOT_FOUND",
      `No job was found for that ${inputNoun}.`,
    );
  }
  return serializeBulkJob(job, { slipFee });
};

const decryptStoredBulkValue = (stored, config, label = "input") => {
  if (
    !stored?.encrypted ||
    stored.redacted ||
    !stored.iv ||
    !stored.data ||
    !stored.authTag
  ) {
    throw conflict(
      "TRACKING_ID_UNAVAILABLE",
      `The ${label} is no longer available.`,
    );
  }
  return decryptValue(stored, config.fieldEncryptionKey);
};

export const decryptBulkJobTrackingId = (job, config) => {
  const inputKey = resolveStoredInputKey(job);
  const stored = job?.maskedInputs?.[inputKey];
  const label = inputKey === "trackingId" ? "tracking ID" : inputKey;
  return decryptStoredBulkValue(stored, config, label);
};

export const decryptBulkJobInput = (job, config) => {
  const inputKey = resolveStoredInputKey(job);
  const stored = job?.maskedInputs?.[inputKey];
  return decryptStoredBulkValue(stored, config, "input");
};

export const decryptBulkJobResultField = (job, key, config) => {
  const stored = job?.result?.[key];
  if (stored === undefined || stored === null || stored === "") return "";
  if (typeof stored === "string") return stored;
  if (stored?.encrypted) {
    return decryptStoredBulkValue(stored, config, "result");
  }
  if (stored?.masked) return stored.masked;
  return "";
};

const resolveServiceForJob = (catalogue, job) =>
  typeof catalogue?.getServiceById === "function"
    ? catalogue.getServiceById(job.serviceId)
    : (catalogue?.services || []).find((entry) => entry.id === job.serviceId) ||
      null;

export const ensureSlipAccess = async ({
  db,
  client,
  config,
  logger,
  catalogue,
  user,
  jobId,
}) => {
  const job = await findOwnedBulkJob({ db, userId: user.id, jobId });
  if (job.status !== "completed") {
    throw conflict(
      "SLIP_NOT_AVAILABLE",
      "The slip is only available for completed jobs.",
    );
  }
  if (!job.fileReference) {
    throw conflict(
      "SLIP_NOT_AVAILABLE",
      "No slip has been uploaded for this job.",
    );
  }
  const filePath = resolveSlipFilePath(job.fileReference);
  if (!filePath || !fs.existsSync(filePath)) {
    throw notFound("FILE_NOT_FOUND", "Slip file not found.");
  }

  const service = resolveServiceForJob(catalogue, job);
  const currentFee = await getSlipFeeForService(db, service);

  let chargeResult = { charged: false, fee: 0, balance: undefined };
  if (!job.slipFeeChargedAt) {
    try {
      chargeResult = await runInTransaction(client, async (session) => {
        const fresh = await db
          .collection("service_requests")
          .findOne({ _id: job._id }, { session });
        if (fresh?.slipFeeChargedAt) {
          return {
            charged: false,
            alreadyCharged: true,
            fee: fresh.slipFee ?? currentFee,
            job: fresh,
          };
        }
        const fee = currentFee;
        let debit = null;
        let balanceAfter;
        if (fee > 0) {
          debit = await debitWallet({
            db,
            session,
            userId: job.userId,
            amount: fee,
            currency: job.currency || "NGN",
            idempotencyKey: `slip-fee:${job._id.toHexString()}`,
            reference: `SLIP-${job._id.toHexString().toUpperCase()}`,
            reason: "slip_fee",
            serviceRequestId: job._id,
            metadata: {
              serviceId: job.serviceId,
              bulkJobId: job._id.toHexString(),
            },
          });
          balanceAfter = debit.balanceAfter;
        }
        const now = new Date();
        const updated = await db
          .collection("service_requests")
          .findOneAndUpdate(
            {
              _id: job._id,
              status: "completed",
              slipFeeChargedAt: { $exists: false },
            },
            {
              $set: {
                slipFee: fee,
                slipFeeChargedAt: now,
                slipFeeChargedKobo: Math.round(fee * 100),
                ...(debit
                  ? {
                      slipFeeTransactionId: debit.transaction._id,
                      balanceAfterSlipFee: debit.balanceAfter,
                    }
                  : {}),
                updatedAt: now,
              },
            },
            { session, returnDocument: "after" },
          );
        if (!updated) {
          return {
            charged: false,
            alreadyCharged: true,
            fee,
            job: fresh,
          };
        }
        await logAudit(
          db,
          {
            actorId: user.id,
            actorRole: user.role,
            action: fee > 0 ? "bulk_job.slip_fee_charged" : "bulk_job.slip_accessed",
            resourceType: "bulk_job",
            resourceId: job._id,
            serviceId: job.serviceId,
            amount: fee,
            currency: job.currency || "NGN",
            metadata: {
              fee,
              ...(debit
                ? { transactionId: toObjectIdString(debit.transaction._id) }
                : {}),
            },
          },
          session,
        );
        return {
          charged: fee > 0,
          fee,
          balance: balanceAfter,
          job: updated,
        };
      });
    } catch (error) {
      if (error?.code === "INSUFFICIENT_BALANCE") throw error;
      logger.error("Slip fee charge failed", {
        jobId: job._id.toHexString(),
        error: error?.message || "unknown error",
      });
      throw error;
    }
  } else {
    chargeResult = {
      charged: false,
      alreadyCharged: true,
      fee: Number(job.slipFee) || 0,
      job,
    };
  }

  const latestJob = chargeResult.job || job;
  return {
    job: latestJob,
    fileReference: latestJob.fileReference,
    filePath: resolveSlipFilePath(latestJob.fileReference),
    downloadUrl: buildBulkSlipDownloadUrl({ job: latestJob, config }),
    fee: chargeResult.fee ?? currentFee,
    feeChargedNow: Boolean(chargeResult.charged),
    alreadyCharged: Boolean(chargeResult.alreadyCharged),
    balance: chargeResult.balance,
  };
};

export const logAdminTrackingIdCopied = async ({ db, actor, job }) => {
  await logAudit(db, {
    actorId: actor.id,
    actorRole: actor.role,
    action: "admin.bulk_job.tracking_id_copied",
    resourceType: "bulk_job",
    resourceId: job._id,
    serviceId: job.serviceId,
    metadata: {
      serviceId: job.serviceId,
      reference: job.reference || null,
      inputKey: resolveStoredInputKey(job),
    },
  });
};

export const buildBulkCopySuccessfulText = ({ jobs }) => {
  const lines = [];
  for (const job of jobs) {
    const input = getMaskedBulkJobInput(job);
    const oldTrackingId = maskedBulkResultField(job, "oldTrackingId");
    const nin = maskedBulkResultField(job, "nin");
    lines.push(
      [input, oldTrackingId, nin].map((value) => String(value ?? "")).join("\t"),
    );
  }
  return lines.join("\n");
};

export const copySuccessfulBulkJobs = async ({
  db,
  userId,
  serviceId,
  bulkConfig,
}) => {
  if (!bulkConfig.copySuccessful) {
    throw badRequest(
      "COPY_SUCCESSFUL_NOT_SUPPORTED",
      "Copy successful is not available for this service.",
    );
  }
  const jobs = await db
    .collection("service_requests")
    .find({
      userId,
      serviceId,
      requestType: "bulk_job",
      status: "completed",
    })
    .sort({ createdAt: 1, _id: 1 })
    .limit(500)
    .toArray();
  const text = buildBulkCopySuccessfulText({ jobs });
  await logAudit(db, {
    actorId: userId,
    actorRole: "user",
    action: "bulk_job.copy_successful",
    resourceType: "bulk_job",
    serviceId,
    metadata: { serviceId, count: jobs.length },
  });
  return { count: jobs.length, text };
};

export const getBulkJobResultCopy = async ({
  db,
  actor,
  job,
  bulkConfig,
}) => {
  if (!bulkConfig.copySuccessful) {
    throw badRequest(
      "COPY_SUCCESSFUL_NOT_SUPPORTED",
      "Copy successful is not available for this service.",
    );
  }
  if (job.status !== "completed") {
    throw conflict(
      "RESULT_NOT_AVAILABLE",
      "Only completed jobs have successful results to copy.",
    );
  }
  const input = getMaskedBulkJobInput(job);
  const oldTrackingId = maskedBulkResultField(job, "oldTrackingId");
  const nin = maskedBulkResultField(job, "nin");
  await logAudit(db, {
    actorId: actor.id,
    actorRole: actor.role,
    action: "admin.bulk_job.result_copied",
    resourceType: "bulk_job",
    resourceId: job._id,
    serviceId: job.serviceId,
    metadata: {
      serviceId: job.serviceId,
      reference: job.reference || null,
    },
  });
  return {
    input,
    oldTrackingId,
    nin,
    text: [input, oldTrackingId, nin]
      .map((value) => String(value ?? ""))
      .join("\t"),
  };
};

export const getBulkJobInputField = (bulkConfig) => {
  if (!bulkConfig || (bulkConfig.inputKey || "trackingId") === "trackingId") {
    return TRACKING_ID_FIELD;
  }
  return Object.freeze({
    name: bulkConfig.inputKey,
    label: bulkConfig.inputLabel,
    sensitive: true,
    validation: "trackingId",
  });
};

export const bulkJobTrackingIdField = TRACKING_ID_FIELD;
