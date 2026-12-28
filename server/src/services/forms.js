import { ObjectId } from "mongodb";

import {
  DEFAULT_FORMS,
  FORM_FIELD_TYPES,
  cloneDefaultForm,
  optionValue,
  validateFormDefinition,
} from "../config/programmeForms.js";
import { fieldValidators } from "../config/serviceValidation.js";
import { runInTransaction } from "../db/mongo.js";
import { logAudit } from "./audit.js";
import { debitWallet } from "./ledger.js";
import { createServiceRequestReference } from "./serviceRequests.js";
import { displayServiceInputs, maskServiceInputs } from "../utils/encryption.js";
import { hashServiceInputs } from "../utils/hash.js";
import {
  badRequest,
  conflict,
  forbidden,
  isDuplicateKeyError,
  unprocessable,
} from "../utils/errors.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";
import { koboToNaira } from "../utils/money.js";
import {
  removeFormUploadFiles,
  serializeFormUploads,
  validateUploadedFile,
  writeFormUploadFile,
} from "./formUploads.js";

export const FORM_SERVICE_PREFIX = "form:";
export const formServiceId = (slug) => `${FORM_SERVICE_PREFIX}${slug}`;

const seedPromises = new WeakMap();

const formStatusMessage = (status) =>
  status === "draft"
    ? "This form is not yet open for submissions."
    : "This form is closed for submissions.";

export const seedDefaultForms = async (db) => {
  const collection = db.collection("forms");
  let inserted = 0;
  const now = new Date();

  for (const definition of DEFAULT_FORMS) {
    const errors = validateFormDefinition(definition);
    if (errors.length > 0) {
      throw new Error(`Invalid default form definition: ${errors.join(" ")}`);
    }
    try {
      const result = await collection.updateOne(
        { slug: definition.slug },
        {
          $setOnInsert: {
            ...cloneDefaultForm(definition),
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );
      if (result.upsertedCount > 0) inserted += 1;
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }
  }
  return inserted;
};

/**
 * Idempotently ensure the built-in programme forms exist. Existing documents
 * are never overwritten so later status/definition updates are preserved.
 */
export const ensureDefaultFormsSeeded = async (db) => {
  let promise = seedPromises.get(db);
  if (!promise) {
    promise = seedDefaultForms(db).catch((error) => {
      seedPromises.delete(db);
      throw error;
    });
    seedPromises.set(db, promise);
  }
  return promise;
};

export const normalizeFormFields = (form) =>
  (Array.isArray(form?.fields) ? form.fields : [])
    .filter(
      (entry) =>
        entry &&
        typeof entry === "object" &&
        typeof (entry.key || entry.name) === "string",
    )
    .map((entry) => {
      const key = entry.key || entry.name;
      return {
        key,
        label:
          typeof entry.label === "string" && entry.label.trim()
            ? entry.label.trim()
            : key,
        type: FORM_FIELD_TYPES.includes(entry.type) ? entry.type : "text",
        required: Boolean(entry.required),
        options: Array.isArray(entry.options) ? entry.options : [],
        helpText: typeof entry.helpText === "string" ? entry.helpText : "",
        sensitive: Boolean(entry.sensitive),
      };
    });

export const serializeForm = (form) => ({
  id: toObjectIdString(form._id),
  slug: form.slug,
  title: form.title,
  description: form.description || "",
  instructions: form.instructions || "",
  turnaroundText: form.turnaroundText || "",
  price: Number(form.price) || 0,
  currency: form.currency || "NGN",
  status: form.status,
  version: Number(form.version) || 1,
  fields: normalizeFormFields(form).map((entry) => ({
    ...entry,
    options: entry.options.map((option) => {
      if (typeof option === "string") return option;
      return {
        label: option?.label ?? optionValue(option) ?? "",
        value: optionValue(option) ?? "",
      };
    }),
  })),
  acceptingSubmissions: form.status === "open",
  statusMessage:
    form.status === "open" ? null : formStatusMessage(form.status),
});

export const buildFormServiceDefinition = (form) => {
  const fields = normalizeFormFields(form);
  return {
    id: formServiceId(form.slug),
    name: form.title,
    category: "forms",
    description: form.description || "",
    costPrice: Number(form.price) || 0,
    price: Number(form.price) || 0,
    currency: form.currency || "NGN",
    providerKey: "form.submission",
    inputs: fields
      .filter((entry) => entry.type !== "file")
      .map((entry) => ({
        name: entry.key,
        label: entry.label,
        type: entry.type,
        required: entry.required,
        options: entry.options,
        sensitive: entry.sensitive,
        ...(entry.type === "select" ? { validation: "choice" } : {}),
      })),
    enabled: true,
    requestable: true,
    requiredRoles: ["user", "staff", "admin"],
    manual: true,
    fulfilment: "manual",
  };
};

const isTruthyCheckbox = (value) =>
  value === true ||
  value === "true" ||
  value === "on" ||
  value === "1" ||
  value === 1;

const isFalseCheckbox = (value) =>
  value === false ||
  value === "false" ||
  value === "off" ||
  value === "0" ||
  value === 0 ||
  value === "" ||
  value === undefined ||
  value === null;

const isValidDateValue = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  if (parsed.toISOString().slice(0, 10) !== value) return false;
  const year = parsed.getUTCFullYear();
  const maxYear = new Date().getFullYear() + 20;
  return year >= 1900 && year <= maxYear;
};

/**
 * Validate submitted values and files strictly against the stored form
 * definition. Unknown fields are rejected rather than silently ignored.
 */
export const validateFormSubmission = ({
  form,
  values = {},
  files = [],
}) => {
  const fields = normalizeFormFields(form);
  const fieldByKey = new Map(fields.map((entry) => [entry.key, entry]));
  const errors = {};
  const normalized = {};
  const fileUploads = [];

  const rawValues =
    values && typeof values === "object" && !Array.isArray(values) ? values : {};

  Object.keys(rawValues).forEach((key) => {
    const field = fieldByKey.get(key);
    if (!field) {
      errors[key] = "Unknown field is not allowed.";
      return;
    }
    if (field.type === "file") {
      const raw = rawValues[key];
      if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
        errors[key] = `${field.label} must be uploaded as a file.`;
      }
    }
  });

  const filesByKey = new Map();
  (files || []).forEach((file) => {
    const key = file?.fieldname;
    if (!key) return;
    const field = fieldByKey.get(key);
    if (!field || field.type !== "file") {
      if (!errors[key]) errors[key] = "Unknown field is not allowed.";
      return;
    }
    if (filesByKey.has(key)) {
      errors[key] = `Only one file can be uploaded for ${field.label}.`;
      return;
    }
    filesByKey.set(key, file);
  });

  fields.forEach((field) => {
    const key = field.key;
    if (errors[key]) return;

    if (field.type === "file") {
      const file = filesByKey.get(key);
      if (!file) {
        if (field.required) errors[key] = `${field.label} is required.`;
        return;
      }
      const check = validateUploadedFile(file);
      if (check.error) {
        errors[key] = `${field.label}: ${check.error}`;
        return;
      }
      fileUploads.push({
        id: new ObjectId(),
        fieldKey: key,
        sensitive: field.sensitive,
        buffer: file.buffer,
        mimeType: check.mimeType,
        size: check.size,
        sha256: check.sha256,
        normalizedExtension: check.normalizedExtension,
      });
      return;
    }

    const raw = rawValues[key];

    if (field.type === "checkbox") {
      const truthy = isTruthyCheckbox(raw);
      const falsy = isFalseCheckbox(raw);
      if (!truthy && !falsy) {
        errors[key] = `Enter a valid value for ${field.label}.`;
        return;
      }
      if (field.required && !truthy) {
        errors[key] = `${field.label} must be checked.`;
        return;
      }
      if (truthy || raw !== undefined) {
        normalized[key] = truthy ? "true" : "false";
      }
      return;
    }

    if (
      raw !== undefined &&
      raw !== null &&
      typeof raw === "object" &&
      !(raw instanceof Date)
    ) {
      errors[key] = `Enter a valid value for ${field.label}.`;
      return;
    }
    const value = raw === undefined || raw === null ? "" : String(raw).trim();
    if (!value) {
      if (field.required) errors[key] = `${field.label} is required.`;
      return;
    }

    switch (field.type) {
      case "text":
        if (value.length > 2000) {
          errors[key] = `${field.label} must be 2000 characters or fewer.`;
          return;
        }
        if (field.key === "nin" && !fieldValidators.nin(value)) {
          errors[key] = "Enter a valid 11-digit NIN.";
          return;
        }
        break;
      case "number":
        if (value.length > 50 || !Number.isFinite(Number(value))) {
          errors[key] = `Enter a valid number for ${field.label}.`;
          return;
        }
        break;
      case "date":
        if (!isValidDateValue(value)) {
          errors[key] = `Enter a valid date for ${field.label}.`;
          return;
        }
        break;
      case "email":
        if (!fieldValidators.email(value)) {
          errors[key] = "Enter a valid email address.";
          return;
        }
        break;
      case "phone":
        if (!fieldValidators.phone(value)) {
          errors[key] =
            "Enter a valid Nigerian phone number (e.g. 08012345678).";
          return;
        }
        break;
      case "select":
        if (
          !field.options.some((option) => String(optionValue(option)) === value)
        ) {
          errors[key] = `Select a valid option for ${field.label}.`;
          return;
        }
        break;
      default:
        errors[key] = `Unsupported field type for ${field.label}.`;
        return;
    }

    normalized[key] = value;
  });

  return {
    errors,
    normalized,
    fileUploads,
    fields,
    hasErrors: Object.keys(errors).length > 0,
  };
};

const buildMaskedFormInputs = ({
  fields,
  normalized,
  uploads,
  fieldEncryptionKey,
}) => {
  const nonFileFields = fields
    .filter((entry) => entry.type !== "file")
    .map((entry) => ({ ...entry, name: entry.key }));
  const masked = maskServiceInputs(
    nonFileFields,
    normalized,
    fieldEncryptionKey,
  );

  (uploads || []).forEach((upload) => {
    const field = fields.find((entry) => entry.key === upload.fieldKey);
    const uploadId = upload.id.toHexString();
    if (field?.sensitive || upload.sensitive) {
      masked[upload.fieldKey] = {
        encrypted: true,
        masked: "[REDACTED]",
        redactOnDisplay: true,
        fileField: true,
        uploadId,
      };
    } else {
      masked[upload.fieldKey] = {
        encrypted: false,
        masked: "[file uploaded]",
        fileField: true,
        uploadId,
      };
    }
  });

  return masked;
};

/**
 * Submit a programme form through the existing service-request lifecycle:
 * wallet debit, pending request, staff claim/complete or reject with refund.
 * The price and field definition come from the stored form, never the client.
 */
export const submitProgrammeForm = async ({
  db,
  client,
  config,
  logger,
  user,
  form,
  values,
  files,
  idempotencyKey,
}) => {
  if (!form) {
    throw badRequest("FORM_NOT_FOUND", "Form not found.");
  }
  if (!idempotencyKey) {
    throw badRequest(
      "IDEMPOTENCY_KEY_REQUIRED",
      "Idempotency-Key header is required for form submissions.",
    );
  }

  const userId = toObjectId(user?.id);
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

  const existingRequest = await db
    .collection("service_requests")
    .findOne({ userId, idempotencyKey });
  if (existingRequest) {
    logger.info("Returning idempotent form submission", {
      requestId: toObjectIdString(existingRequest._id),
      formSlug: form.slug,
    });
    return { request: existingRequest, replay: true };
  }

  if (form.status !== "open") {
    throw forbidden("FORM_NOT_OPEN", formStatusMessage(form.status));
  }

  const validation = validateFormSubmission({ form, values, files });
  if (validation.hasErrors) {
    throw unprocessable(
      "VALIDATION_ERROR",
      "Please check the submitted details.",
      { fields: validation.errors },
    );
  }

  const { fields, normalized, fileUploads } = validation;
  const amount = Number(form.price) || 0;
  const currency = form.currency || "NGN";
  const now = new Date();
  const storedNames = [];

  try {
    const preparedUploads = [];
    for (const entry of fileUploads) {
      const { storedName } = await writeFormUploadFile(
        entry.buffer,
        entry.normalizedExtension,
      );
      storedNames.push(storedName);
      preparedUploads.push({
        id: entry.id,
        fieldKey: entry.fieldKey,
        storedName,
        mimeType: entry.mimeType,
        size: entry.size,
        sha256: entry.sha256,
        sensitive: entry.sensitive,
        createdAt: now,
        deletedAt: null,
      });
    }

    const maskedInputs = buildMaskedFormInputs({
      fields,
      normalized,
      uploads: preparedUploads,
      fieldEncryptionKey: config.fieldEncryptionKey,
    });
    const serviceFields = fields
      .filter((entry) => entry.type !== "file")
      .map((entry) => ({ ...entry, name: entry.key }));
    const sensitiveHashes = hashServiceInputs(
      serviceFields,
      normalized,
      config.identifierHashSecret,
    );

    const requestId = new ObjectId();
    const reference = createServiceRequestReference(requestId);
    const serviceId = formServiceId(form.slug);
    const formVersion = Number(form.version) || 1;

    try {
      const requestDoc = await runInTransaction(client, async (session) => {
        const doc = {
          _id: requestId,
          userId,
          serviceId,
          resultType: null,
          serviceName: form.title,
          category: "forms",
          amount,
          currency,
          reference,
          status: "pending",
          idempotencyKey,
          maskedInputs,
          sensitiveHashes,
          providerKey: "form.submission",
          fulfilment: "manual",
          formId: form._id || null,
          formSlug: form.slug,
          formVersion,
          formTitle: form.title,
          formFields: fields,
          formUploads: preparedUploads,
          createdAt: now,
          updatedAt: now,
        };

        await db.collection("service_requests").insertOne(doc, { session });

        let debitTransactionId = null;
        let balanceAfterDebit = 0;
        if (amount > 0) {
          const debit = await debitWallet({
            db,
            session,
            userId,
            amount,
            currency,
            idempotencyKey,
            reference: `DEBIT-${requestId.toHexString()}`,
            serviceRequestId: requestId,
            metadata: { serviceId, formSlug: form.slug },
            now,
          });
          debitTransactionId = debit.transaction._id;
          balanceAfterDebit = debit.balanceAfter;
          await db.collection("service_requests").updateOne(
            { _id: requestId },
            {
              $set: {
                debitTransactionId,
                balanceAfterDebit,
                updatedAt: now,
              },
            },
            { session },
          );
        } else {
          const wallet = await db
            .collection("wallets")
            .findOne({ userId }, { session });
          balanceAfterDebit = koboToNaira(wallet?.balanceKobo || 0);
        }

        await logAudit(
          db,
          {
            actorId: userId,
            actorRole: user.role,
            action: "form.submitted",
            resourceType: "service_request",
            resourceId: requestId,
            serviceId,
            amount,
            currency,
            status: "pending",
            metadata: {
              idempotencyKey,
              reference,
              formSlug: form.slug,
              formVersion,
              uploadCount: preparedUploads.length,
              debitTransactionId: debitTransactionId
                ? toObjectIdString(debitTransactionId)
                : null,
            },
          },
          session,
        );

        return {
          ...doc,
          debitTransactionId,
          balanceAfterDebit,
          updatedAt: now,
        };
      });

      return { request: requestDoc, replay: false };
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const existing = await db
          .collection("service_requests")
          .findOne({ userId, idempotencyKey });
        if (existing) {
          logger.info("Returning idempotent form submission", {
            requestId: toObjectIdString(existing._id),
            formSlug: form.slug,
          });
          await removeFormUploadFiles(storedNames);
          storedNames.length = 0;
          return { request: existing, replay: true };
        }
        throw conflict(
          "REQUEST_IN_PROGRESS",
          "A request with this idempotency key is already being processed. Please retry shortly.",
        );
      }
      throw error;
    }
  } catch (error) {
    await removeFormUploadFiles(storedNames);
    throw error;
  }
};

export const listProgrammeFormSubmissions = async (
  db,
  userId,
  slug,
  { limit = 50 } = {},
) => {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const docs = await db
    .collection("service_requests")
    .find({ userId, formSlug: slug })
    .sort({ createdAt: -1, _id: -1 })
    .limit(safeLimit)
    .toArray();

  return docs.map((doc) => ({
    id: toObjectIdString(doc._id),
    reference: doc.reference || doc.providerReference || null,
    formSlug: doc.formSlug,
    formVersion: doc.formVersion,
    status: doc.status,
    maskedInputs: displayServiceInputs(doc.maskedInputs || {}),
    message:
      doc.failureReason ||
      doc.rejectionReason ||
      doc.error?.message ||
      doc.note ||
      doc.result?.message ||
      (doc.status === "pending"
        ? "Request submitted and awaiting staff/admin fulfilment."
        : null),
    refundReference: doc.refundReference || null,
    price: doc.amount,
    currency: doc.currency || "NGN",
    uploads: serializeFormUploads(doc.formUploads),
    hasResult: Boolean(doc.result || doc.fileReference),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  }));
};

export const buildFormSubmissionPendingResponse = (result, form) => {
  const request = result.request;
  const uploads = serializeFormUploads(request.formUploads);
  return {
    success: true,
    requestId: toObjectIdString(request._id),
    serviceId: request.serviceId,
    serviceName: request.serviceName,
    formSlug: request.formSlug || form.slug,
    formVersion: request.formVersion || Number(form.version) || 1,
    form: {
      slug: request.formSlug || form.slug,
      version: request.formVersion || Number(form.version) || 1,
      title: request.formTitle || form.title,
    },
    status: request.status,
    amount: request.amount,
    currency: request.currency || "NGN",
    balance:
      request.balanceAfterDebit !== undefined
        ? request.balanceAfterDebit
        : null,
    reference: request.reference || request.providerReference || null,
    providerReference: request.providerReference || null,
    maskedInputs: displayServiceInputs(request.maskedInputs || {}),
    uploads,
    result: null,
    message:
      request.status === "pending"
        ? "Request submitted and awaiting staff/admin fulfilment."
        : request.rejectionReason ||
          request.error?.message ||
          request.note ||
          (request.status === "completed"
            ? "Request completed."
            : "Request status updated."),
    ...(result.replay ? { idempotentReplay: true } : {}),
  };
};
