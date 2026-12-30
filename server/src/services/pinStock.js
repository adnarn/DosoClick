import { ObjectId } from "mongodb";

import { runInTransaction } from "../db/mongo.js";
import { defaultCatalogue } from "../config/catalogue.js";
import { hashSensitiveValue } from "../utils/hash.js";
import {
  decryptValue,
  encryptValue,
  maskIdentifier,
} from "../utils/encryption.js";
import {
  badRequest,
  conflict,
  isDuplicateKeyError,
  notFound,
} from "../utils/errors.js";
import { toObjectId, toObjectIdString } from "../utils/ids.js";
import { logAudit } from "./audit.js";
import { creditWallet } from "./ledger.js";
import { createRequestNotification } from "./notifications.js";
import { STOCK_SERVICE_IDS, isStockService } from "../../../shared/serviceFulfilment.mjs";

const MAX_PIN_LENGTH = 500;
const MAX_SERIAL_LENGTH = 200;
const MAX_BATCH_LENGTH = 100;
const MAX_CSV_ROWS = 5000;

/**
 * Per-service stock requirements. WAEC PIN products always require a serial;
 * NECO products accept a token/PIN with an optional serial.
 */
export const STOCK_SERVICE_CONFIG = Object.freeze({
  "waec-checker-pin": Object.freeze({ requiresSerial: true }),
  "waec-verification-pin": Object.freeze({ requiresSerial: true }),
  "neco-token": Object.freeze({ requiresSerial: false }),
  "neco-everify-pin": Object.freeze({ requiresSerial: false }),
});

export const getStockServiceConfig = (serviceId) =>
  STOCK_SERVICE_CONFIG[serviceId] || null;

export const isSupportedStockService = (serviceId) =>
  isStockService(serviceId) && Boolean(getStockServiceConfig(serviceId));

export const serviceNameForStock = (serviceId) =>
  defaultCatalogue.getServiceById(serviceId)?.name || serviceId || "PIN service";

const cleanText = (value) =>
  value === undefined || value === null ? "" : String(value).trim();

const hasControlChars = (value) => /[\r\n\t]/.test(value);

const normalizePinStockPin = (value) => cleanText(value);
const normalizePinStockSerial = (value) => {
  const cleaned = cleanText(value);
  return cleaned || null;
};

export const hashPinStockPin = ({ serviceId, pin, secret }) =>
  hashSensitiveValue(`${serviceId}:${normalizePinStockPin(pin)}`, secret);

const encryptStockField = (value, config) => ({
  encrypted: true,
  masked: maskIdentifier(value),
  ...encryptValue(String(value), config.fieldEncryptionKey),
});

const buildEncryptedStockFields = ({ pin, serial, config }) => ({
  pin: encryptStockField(pin, config),
  ...(serial ? { serial: encryptStockField(serial, config) } : {}),
});

/**
 * Validate and normalize one stock row. Returns { error } or the normalized
 * row values. Never includes the raw values in error messages.
 */
export const validateStockRow = ({
  serviceId,
  pin,
  serial,
  batch,
  costPrice,
  defaultCostPrice,
}) => {
  const config = getStockServiceConfig(serviceId);
  if (!config) {
    return { error: "Unknown or unsupported PIN service." };
  }

  const normalizedPin = normalizePinStockPin(pin);
  if (!normalizedPin) return { error: "PIN or token is required." };
  if (
    normalizedPin.length > MAX_PIN_LENGTH ||
    hasControlChars(normalizedPin)
  ) {
    return { error: "PIN or token is invalid." };
  }

  const normalizedSerial = normalizePinStockSerial(serial);
  if (config.requiresSerial && !normalizedSerial) {
    return { error: "Serial is required for this service." };
  }
  if (
    normalizedSerial &&
    (normalizedSerial.length > MAX_SERIAL_LENGTH ||
      hasControlChars(normalizedSerial))
  ) {
    return { error: "Serial is invalid." };
  }

  const normalizedBatch = cleanText(batch) || null;
  if (normalizedBatch && normalizedBatch.length > MAX_BATCH_LENGTH) {
    return { error: "Batch is too long." };
  }

  let normalizedCostPrice;
  const rawCost =
    costPrice === undefined || costPrice === null ? "" : String(costPrice).trim();
  if (rawCost === "") {
    normalizedCostPrice =
      defaultCostPrice === undefined || defaultCostPrice === null
        ? Number(defaultCatalogue.getServiceById(serviceId)?.costPrice ?? 0)
        : Number(defaultCostPrice);
  } else {
    normalizedCostPrice = Number(rawCost);
  }
  if (
    !Number.isFinite(normalizedCostPrice) ||
    normalizedCostPrice < 0 ||
    normalizedCostPrice > 1_000_000_000
  ) {
    return { error: "Cost price is invalid." };
  }

  return {
    serviceId,
    pin: normalizedPin,
    serial: normalizedSerial,
    batch: normalizedBatch,
    costPrice: normalizedCostPrice,
  };
};

export const serializePinStockItem = (item) => {
  if (!item) return null;
  return {
    id: toObjectIdString(item._id),
    serviceId: item.serviceId,
    serviceName: serviceNameForStock(item.serviceId),
    status: item.status,
    batch: item.batch ?? null,
    costPrice: item.costPrice ?? null,
    hasSerial: Boolean(item.serial),
    pinMasked: item.pin?.masked || "[REDACTED]",
    serialMasked: item.serial?.masked || null,
    requestId: toObjectIdString(item.requestId),
    soldAt: item.soldAt || null,
    disabledAt: item.disabledAt || null,
    replacedAt: item.replacedAt || null,
    replacedByItemId: toObjectIdString(item.replacedByItemId),
    replacementForItemId: toObjectIdString(item.replacementForItemId),
    refundedAt: item.refundedAt || null,
    refundReference: item.refundReference || null,
    faultyReason: item.faultyReason || null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
};

const buildPinResultEntry = (item) => ({
  pin: item.pin,
  ...(item.serial ? { serial: item.serial } : {}),
  ...(item._id ? { stockItemId: toObjectIdString(item._id) } : {}),
});

export const getPinResultEntries = (result) => {
  if (!result || typeof result !== "object") return [];
  if (Array.isArray(result.pins)) return result.pins;
  if (result.pin) {
    return [
      {
        pin: result.pin,
        ...(result.serial ? { serial: result.serial } : {}),
      },
    ];
  }
  return [];
};

export const hasRedactedPinResult = (result) => {
  if (!result || typeof result !== "object") return false;
  if (result.pin?.redacted || result.serial?.redacted) return true;
  return getPinResultEntries(result).some(
    (entry) =>
      !entry?.refunded &&
      (entry?.pin?.redacted || entry?.serial?.redacted),
  );
};

export const buildPinStockRequestResult = ({ item, items }) => {
  const stockItems = Array.isArray(items) ? items : item ? [item] : [];
  if (stockItems.length === 1) {
    return {
      type: "pin",
      title: "PIN ready",
      ...buildPinResultEntry(stockItems[0]),
    };
  }
  return {
    type: "pin",
    title: "PIN ready",
    quantity: stockItems.length,
    pins: stockItems.map(buildPinResultEntry),
  };
};

/**
 * Redact encrypted PIN values from a stored result while preserving the
 * result shape for single and multi-PIN purchases.
 */
export const redactPinResultFields = (result) => {
  if (!result || typeof result !== "object") {
    return { result, changed: false };
  }
  const nextResult = { ...result };
  let changed = false;
  const redactField = (field) => {
    if (
      field &&
      typeof field === "object" &&
      field.encrypted &&
      !field.redacted &&
      (field.iv || field.data || field.authTag)
    ) {
      changed = true;
      return {
        encrypted: true,
        redacted: true,
        masked: "[REDACTED]",
      };
    }
    return field;
  };

  if (Array.isArray(nextResult.pins)) {
    nextResult.pins = nextResult.pins.map((entry) => {
      if (!entry || typeof entry !== "object") return entry;
      const pin = redactField(entry.pin);
      const serial = entry.serial ? redactField(entry.serial) : entry.serial;
      if (pin === entry.pin && serial === entry.serial) return entry;
      return {
        ...entry,
        pin,
        ...(entry.serial !== undefined ? { serial } : {}),
      };
    });
  }
  if (Object.prototype.hasOwnProperty.call(nextResult, "pin")) {
    nextResult.pin = redactField(nextResult.pin);
  }
  if (Object.prototype.hasOwnProperty.call(nextResult, "serial")) {
    nextResult.serial = redactField(nextResult.serial);
  }
  return { result: changed ? nextResult : result, changed };
};

export const isRevealablePinField = (field) =>
  Boolean(
    field &&
      field.encrypted &&
      !field.redacted &&
      field.iv &&
      field.data &&
      field.authTag,
  );

/**
 * Decrypt encrypted PIN result value(s) for the request owner/admin response.
 * Returns null when every entry is missing, refunded or redacted. A multi-PIN
 * request returns { pins: [...] }; a legacy/single request returns { pin }.
 * Callers must never log or persist the returned plaintext.
 */
export const revealStockPinResult = (request, config) => {
  const result = request?.result;
  if (!result || typeof result !== "object") return null;
  const isMulti = Array.isArray(result.pins);
  const activeEntries = getPinResultEntries(result).filter(
    (entry) => entry && !entry.refunded,
  );
  if (activeEntries.length === 0) return null;

  const revealed = [];
  for (const entry of activeEntries) {
    const pinField = entry.pin;
    const serialField = entry.serial;
    if (!isRevealablePinField(pinField)) return null;
    if (serialField && !isRevealablePinField(serialField)) return null;
    try {
      revealed.push({
        pin: decryptValue(pinField, config.fieldEncryptionKey),
        ...(serialField
          ? { serial: decryptValue(serialField, config.fieldEncryptionKey) }
          : {}),
      });
    } catch {
      return null;
    }
  }

  if (isMulti) return { pins: revealed };
  return revealed[0];
};

/**
 * Atomically take one available item for a service. Must be called inside a
 * transaction. Returns null if no available item exists.
 */
/**
 * Replace one PIN entry inside a stored request result. Single-PIN requests
 * keep their legacy result shape; multi-PIN requests keep all other entries.
 */
export const replacePinResultEntry = ({ result, targetItemId, replacement }) => {
  const replacementEntry = buildPinResultEntry(replacement);
  const targetId = toObjectIdString(targetItemId);
  if (Array.isArray(result?.pins)) {
    let replaced = false;
    const pins = result.pins.map((entry) => {
      if (
        !replaced &&
        entry &&
        toObjectIdString(entry.stockItemId) === targetId
      ) {
        replaced = true;
        return replacementEntry;
      }
      return entry;
    });
    if (replaced) {
      return {
        ...result,
        pins,
      };
    }
  }
  return buildPinStockRequestResult({ item: replacement });
};

export const reserveStockItem = async ({
  db,
  session,
  serviceId,
  requestId,
  now = new Date(),
  replacementForItemId = null,
}) =>
  db.collection("pin_stock").findOneAndUpdate(
    { serviceId, status: "available" },
    {
      $set: {
        status: "sold",
        requestId,
        soldAt: now,
        updatedAt: now,
        ...(replacementForItemId
          ? { replacementForItemId }
          : {}),
      },
    },
    {
      sort: { createdAt: 1, _id: 1 },
      session,
      returnDocument: "after",
    },
  );

/**
 * Atomically reserve `quantity` available items for a service inside an
 * existing transaction. Callers must throw/abort if fewer items are returned.
 */
export const reserveStockItems = async ({
  db,
  session,
  serviceId,
  requestId,
  quantity = 1,
  now = new Date(),
}) => {
  const items = [];
  for (let index = 0; index < quantity; index += 1) {
    const item = await reserveStockItem({
      db,
      session,
      serviceId,
      requestId,
      now,
    });
    if (!item) break;
    items.push(item);
  }
  return items;
};

const thresholdForConfig = (config) => {
  const parsed = Number(config?.pinStockLowThreshold);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 5;
};

/** Notify every active admin when available stock is at or below threshold. */
export const notifyLowStock = async ({
  db,
  session = null,
  config,
  serviceId,
  serviceName,
  availableCount,
  now = new Date(),
}) => {
  const threshold = thresholdForConfig(config);
  if (availableCount > threshold) return 0;
  const options = session ? { session } : {};
  const admins = await db
    .collection("users")
    .find(
      { role: "admin", status: { $ne: "suspended" } },
      { projection: { _id: 1 }, ...options },
    )
    .toArray();
  let created = 0;
  for (const admin of admins) {
    const existing = await db.collection("notifications").findOne(
      {
        userId: admin._id,
        type: "pin_stock_low",
        serviceId,
        readAt: null,
      },
      options,
    );
    if (existing) continue;
    await db.collection("notifications").insertOne(
      {
        userId: admin._id,
        type: "pin_stock_low",
        title: "PIN stock low",
        body: `${serviceName || serviceNameForStock(serviceId)} has ${availableCount} PIN(s) available (threshold ${threshold}).`,
        requestId: null,
        serviceId,
        readAt: null,
        createdAt: now,
      },
      options,
    );
    created += 1;
  }
  return created;
};

export const addSinglePinStockItem = async ({
  db,
  config,
  actor,
  serviceId,
  pin,
  serial,
  batch,
  costPrice,
}) => {
  if (!isStockService(serviceId)) {
    throw badRequest(
      "PIN_STOCK_NOT_SUPPORTED",
      "This service does not use PIN stock fulfilment.",
    );
  }
  const validated = validateStockRow({
    serviceId,
    pin,
    serial,
    batch,
    costPrice,
  });
  if (validated.error) {
    throw badRequest("VALIDATION_ERROR", validated.error);
  }

  const now = new Date();
  const keyedHash = hashPinStockPin({
    serviceId,
    pin: validated.pin,
    secret: config.identifierHashSecret,
  });
  const doc = {
    _id: new ObjectId(),
    serviceId,
    keyedHash,
    ...buildEncryptedStockFields({
      pin: validated.pin,
      serial: validated.serial,
      config,
    }),
    status: "available",
    batch: validated.batch,
    costPrice: validated.costPrice,
    requestId: null,
    soldAt: null,
    createdAt: now,
    updatedAt: now,
    source: "single",
  };

  try {
    await db.collection("pin_stock").insertOne(doc);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw conflict("PIN_DUPLICATE", "This PIN already exists in stock.");
    }
    throw error;
  }

  await logAudit(db, {
    actorId: actor.id,
    actorRole: actor.role,
    action: "admin.pin_stock.added",
    resourceType: "pin_stock",
    resourceId: doc._id,
    serviceId,
    metadata: {
      batch: doc.batch,
      costPrice: doc.costPrice,
      hasSerial: Boolean(doc.serial),
    },
  });

  return serializePinStockItem(doc);
};

const parseCsvText = (csvText) => {
  if (typeof csvText !== "string" || !csvText.trim()) {
    throw badRequest("VALIDATION_ERROR", "CSV content is required.");
  }
  const text = csvText.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows
    .map((cells) => cells.map((cell) => cell.trim()))
    .filter((cells) => cells.length > 0 && cells.some((cell) => cell !== ""));
};

const normalizeHeader = (header) =>
  String(header || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const headerIndexFor = (header) => {
  const aliases = {
    serviceid: "serviceId",
    service: "serviceId",
    pin: "pin",
    token: "token",
    serial: "serial",
    serialnumber: "serial",
    batch: "batch",
    costprice: "costPrice",
    cost: "costPrice",
  };
  return aliases[normalizeHeader(header)] || null;
};

const createEmptyServiceCounts = () => {
  const counts = {};
  for (const serviceId of STOCK_SERVICE_IDS) {
    counts[serviceId] = {
      valid: 0,
      invalid: 0,
      duplicate: 0,
      total: 0,
    };
  }
  return counts;
};

const summarizeRows = ({ valid, invalid, duplicate }) => {
  const byService = createEmptyServiceCounts();
  const bucketFor = (serviceId) => {
    const key = serviceId && typeof serviceId === "string" ? serviceId : "unknown";
    if (!byService[key]) {
      byService[key] = { valid: 0, invalid: 0, duplicate: 0, total: 0 };
    }
    return byService[key];
  };
  valid.forEach((row) => {
    const bucket = bucketFor(row.serviceId);
    bucket.valid += 1;
    bucket.total += 1;
  });
  invalid.forEach((row) => {
    const bucket = bucketFor(row.serviceId);
    bucket.invalid += 1;
    bucket.total += 1;
  });
  duplicate.forEach((row) => {
    const bucket = bucketFor(row.serviceId);
    bucket.duplicate += 1;
    bucket.total += 1;
  });
  return {
    total: valid.length + invalid.length + duplicate.length,
    valid: valid.length,
    invalid: invalid.length,
    duplicate: duplicate.length,
    byService,
  };
};

const serializePreviewRow = (row) => ({
  row: row.row,
  serviceId: row.serviceId || null,
  pinMasked: row.pinMasked,
  serialMasked: row.serialMasked,
  ...(row.batch !== undefined ? { batch: row.batch } : {}),
  ...(row.costPrice !== undefined ? { costPrice: row.costPrice } : {}),
  ...(row.reason ? { reason: row.reason } : {}),
});

const serializeAnalysis = ({ valid, invalid, duplicate }) => ({
  valid: valid.map(serializePreviewRow),
  invalid: invalid.map(serializePreviewRow),
  duplicate: duplicate.map(serializePreviewRow),
  summary: summarizeRows({ valid, invalid, duplicate }),
});

const analyzeCsvRows = async ({
  db,
  config,
  csv,
  defaultServiceId,
  defaultBatch,
  defaultCostPrice,
}) => {
  const rows = parseCsvText(csv);
  if (rows.length < 1) {
    throw badRequest("VALIDATION_ERROR", "CSV is empty.");
  }
  const headerRow = rows[0];
  const dataRows = rows.slice(1);
  if (dataRows.length < 1) {
    throw badRequest("VALIDATION_ERROR", "CSV has no data rows.");
  }
  if (dataRows.length > MAX_CSV_ROWS) {
    throw badRequest(
      "VALIDATION_ERROR",
      `CSV has too many rows (max ${MAX_CSV_ROWS}).`,
    );
  }

  const indexes = {};
  headerRow.forEach((header, index) => {
    const key = headerIndexFor(header);
    if (key && indexes[key] === undefined) indexes[key] = index;
  });
  if (indexes.pin === undefined && indexes.token === undefined) {
    throw badRequest(
      "VALIDATION_ERROR",
      "CSV must include a pin or token column.",
    );
  }

  const cell = (cells, index) =>
    index === undefined ? "" : cleanText(cells[index]);

  const valid = [];
  const invalid = [];
  const duplicate = [];
  const seenInFile = new Map();
  const candidates = [];

  dataRows.forEach((cells, index) => {
    const row = index + 2;
    const serviceId =
      cell(cells, indexes.serviceId) || cleanText(defaultServiceId) || null;
    const pinRaw =
      cell(cells, indexes.pin) || cell(cells, indexes.token);
    const serialRaw = cell(cells, indexes.serial);
    const batchRaw = cell(cells, indexes.batch) || cleanText(defaultBatch);
    const costRaw = cell(cells, indexes.costPrice);
    const pinMasked = pinRaw ? maskIdentifier(pinRaw) : null;
    const serialMasked = serialRaw ? maskIdentifier(serialRaw) : null;

    const validated = validateStockRow({
      serviceId,
      pin: pinRaw,
      serial: serialRaw,
      batch: batchRaw,
      costPrice: costRaw || defaultCostPrice,
    });
    if (validated.error) {
      invalid.push({
        row,
        serviceId: serviceId && isStockService(serviceId) ? serviceId : "unknown",
        pinMasked,
        serialMasked,
        reason: validated.error,
      });
      return;
    }

    const keyedHash = hashPinStockPin({
      serviceId,
      pin: validated.pin,
      secret: config.identifierHashSecret,
    });
    if (seenInFile.has(keyedHash)) {
      duplicate.push({
        row,
        serviceId,
        pinMasked,
        serialMasked,
        reason: "Duplicate row in CSV.",
      });
      return;
    }
    seenInFile.set(keyedHash, row);
    candidates.push({
      row,
      serviceId,
      pin: validated.pin,
      serial: validated.serial,
      batch: validated.batch,
      costPrice: validated.costPrice,
      keyedHash,
      pinMasked,
      serialMasked,
    });
  });

  const hashes = candidates.map((candidate) => candidate.keyedHash);
  const existingSet = new Set();
  if (hashes.length > 0) {
    const existing = await db
      .collection("pin_stock")
      .find(
        { keyedHash: { $in: hashes } },
        { projection: { keyedHash: 1 } },
      )
      .toArray();
    existing.forEach((doc) => existingSet.add(doc.keyedHash));
  }

  candidates.forEach((candidate) => {
    if (existingSet.has(candidate.keyedHash)) {
      duplicate.push({
        row: candidate.row,
        serviceId: candidate.serviceId,
        pinMasked: candidate.pinMasked,
        serialMasked: candidate.serialMasked,
        reason: "PIN already exists in stock.",
      });
      return;
    }
    valid.push(candidate);
  });

  return { valid, invalid, duplicate };
};

export const previewPinStockCsv = async ({
  db,
  config,
  csv,
  defaultServiceId,
  defaultBatch,
  defaultCostPrice,
}) => {
  if (defaultServiceId && !isStockService(defaultServiceId)) {
    throw badRequest(
      "PIN_STOCK_NOT_SUPPORTED",
      "This service does not use PIN stock fulfilment.",
    );
  }
  const analysis = await analyzeCsvRows({
    db,
    config,
    csv,
    defaultServiceId,
    defaultBatch,
    defaultCostPrice,
  });
  return serializeAnalysis(analysis);
};

export const importPinStockCsv = async ({
  db,
  config,
  actor,
  csv,
  defaultServiceId,
  defaultBatch,
  defaultCostPrice,
}) => {
  if (defaultServiceId && !isStockService(defaultServiceId)) {
    throw badRequest(
      "PIN_STOCK_NOT_SUPPORTED",
      "This service does not use PIN stock fulfilment.",
    );
  }
  const analysis = await analyzeCsvRows({
    db,
    config,
    csv,
    defaultServiceId,
    defaultBatch,
    defaultCostPrice,
  });
  if (analysis.valid.length > 0) {
    const now = new Date();
    const docs = analysis.valid.map((row) => ({
      _id: new ObjectId(),
      serviceId: row.serviceId,
      keyedHash: row.keyedHash,
      ...buildEncryptedStockFields({
        pin: row.pin,
        serial: row.serial,
        config,
      }),
      status: "available",
      batch: row.batch,
      costPrice: row.costPrice,
      requestId: null,
      soldAt: null,
      createdAt: now,
      updatedAt: now,
      source: "csv",
    }));
    try {
      await db.collection("pin_stock").insertMany(docs, { ordered: false });
    } catch (error) {
      const writeErrors = Array.isArray(error?.writeErrors)
        ? error.writeErrors
        : [];
      const duplicateIndexes = new Set(
        writeErrors
          .filter((entry) => entry?.code === 11000 || entry?.err?.code === 11000)
          .map((entry) => entry.index),
      );
      const nonDuplicate = writeErrors.filter(
        (entry) =>
          !(entry?.code === 11000 || entry?.err?.code === 11000),
      );
      if (nonDuplicate.length > 0 || duplicateIndexes.size === 0) {
        throw error;
      }
      const raced = analysis.valid.filter((_, index) =>
        duplicateIndexes.has(index),
      );
      analysis.valid = analysis.valid.filter(
        (_, index) => !duplicateIndexes.has(index),
      );
      analysis.duplicate = [
        ...analysis.duplicate,
        ...raced.map((row) => ({
          row: row.row,
          serviceId: row.serviceId,
          pinMasked: row.pinMasked,
          serialMasked: row.serialMasked,
          reason: "PIN already exists in stock.",
        })),
      ];
    }
  }

  const serialized = serializeAnalysis(analysis);
  await logAudit(db, {
    actorId: actor.id,
    actorRole: actor.role,
    action: "admin.pin_stock.imported",
    resourceType: "pin_stock",
    resourceId: null,
    serviceId: defaultServiceId || null,
    metadata: {
      inserted: serialized.summary.valid,
      invalid: serialized.summary.invalid,
      duplicate: serialized.summary.duplicate,
      total: serialized.summary.total,
      byService: serialized.summary.byService,
      batch: defaultBatch || null,
    },
  });

  return {
    insertedCount: serialized.summary.valid,
    ...serialized,
  };
};

export const listPinStock = async ({
  db,
  config,
  serviceId,
  status,
  batch,
  page = 1,
  limit = 50,
}) => {
  const filter = {};
  if (serviceId) filter.serviceId = serviceId;
  if (status) filter.status = status;
  if (batch) filter.batch = batch;

  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const safeLimit = Math.min(100, Math.max(1, Math.floor(Number(limit) || 50)));
  const [total, docs, aggregate] = await Promise.all([
    db.collection("pin_stock").countDocuments(filter),
    db
      .collection("pin_stock")
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .toArray(),
    db
      .collection("pin_stock")
      .aggregate([
        {
          $group: {
            _id: { serviceId: "$serviceId", status: "$status" },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray(),
  ]);

  const threshold = thresholdForConfig(config);
  const counts = {};
  for (const entry of STOCK_SERVICE_IDS) {
    counts[entry] = {
      available: 0,
      sold: 0,
      disabled: 0,
      total: 0,
      lowStockThreshold: threshold,
      lowStock: true,
    };
  }
  aggregate.forEach((entry) => {
    const serviceIdKey = entry._id?.serviceId;
    const statusKey = entry._id?.status;
    if (!counts[serviceIdKey]) {
      counts[serviceIdKey] = {
        available: 0,
        sold: 0,
        disabled: 0,
        total: 0,
        lowStockThreshold: threshold,
        lowStock: true,
      };
    }
    if (["available", "sold", "disabled"].includes(statusKey)) {
      counts[serviceIdKey][statusKey] += entry.count;
      counts[serviceIdKey].total += entry.count;
    }
  });
  Object.values(counts).forEach((entry) => {
    entry.lowStock = entry.available <= threshold;
  });

  return {
    items: docs.map(serializePinStockItem),
    counts,
    lowStockThreshold: threshold,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
};

export const disablePinStockItem = async ({ db, config, actor, itemId }) => {
  const stockId = toObjectId(itemId);
  if (!stockId) {
    throw badRequest("INVALID_PIN_STOCK_ID", "Invalid PIN stock item ID.");
  }
  const now = new Date();
  const updated = await db.collection("pin_stock").findOneAndUpdate(
    { _id: stockId, status: "available" },
    { $set: { status: "disabled", disabledAt: now, updatedAt: now } },
    { returnDocument: "after" },
  );
  if (!updated) {
    const existing = await db
      .collection("pin_stock")
      .findOne({ _id: stockId });
    if (!existing) {
      throw notFound("PIN_STOCK_ITEM_NOT_FOUND", "PIN stock item not found.");
    }
    throw conflict(
      "PIN_STOCK_NOT_AVAILABLE",
      "Only unsold PINs can be disabled.",
    );
  }

  await logAudit(db, {
    actorId: actor.id,
    actorRole: actor.role,
    action: "admin.pin_stock.disabled",
    resourceType: "pin_stock",
    resourceId: updated._id,
    serviceId: updated.serviceId,
    metadata: { batch: updated.batch ?? null },
  });

  const available = await db
    .collection("pin_stock")
    .countDocuments({ serviceId: updated.serviceId, status: "available" });
  await notifyLowStock({
    db,
    config,
    serviceId: updated.serviceId,
    serviceName: serviceNameForStock(updated.serviceId),
    availableCount: available,
    now,
  });

  return serializePinStockItem(updated);
};

const loadStockAndRequest = async ({ db, itemId, session }) => {
  const stockId = toObjectId(itemId);
  if (!stockId) {
    throw badRequest("INVALID_PIN_STOCK_ID", "Invalid PIN stock item ID.");
  }
  const options = session ? { session } : {};
  const item = await db.collection("pin_stock").findOne({ _id: stockId }, options);
  if (!item) {
    throw notFound("PIN_STOCK_ITEM_NOT_FOUND", "PIN stock item not found.");
  }
  if (item.status !== "sold") {
    throw conflict(
      "PIN_NOT_SOLD",
      "Only a sold PIN can be replaced or refunded.",
    );
  }
  if (!item.requestId) {
    throw conflict(
      "PIN_NOT_SOLD",
      "This PIN is not linked to a service request.",
    );
  }
  const request = await db
    .collection("service_requests")
    .findOne({ _id: item.requestId }, options);
  if (!request) {
    throw notFound("REQUEST_NOT_FOUND", "Service request not found.");
  }
  return { item, request };
};

export const replaceFaultyPinStockItem = async ({
  db,
  client,
  config,
  actor,
  itemId,
  reason,
}) => {
  const cleanReason = cleanText(reason);
  if (!cleanReason) {
    throw badRequest("VALIDATION_ERROR", "A reason is required.");
  }
  return runInTransaction(client, async (session) => {
    const { item, request } = await loadStockAndRequest({
      db,
      itemId,
      session,
    });
    if (item.replacedAt) {
      throw conflict(
        "PIN_ALREADY_REPLACED",
        "This faulty PIN has already been replaced.",
      );
    }
    if (item.refundedAt || request.status === "refunded") {
      throw conflict(
        "PIN_ALREADY_REFUNDED",
        "A refunded PIN cannot be replaced.",
      );
    }
    if (request.status !== "completed") {
      throw conflict(
        "PIN_REQUEST_NOT_COMPLETED",
        "Only a completed PIN request can be replaced.",
      );
    }
    if (request.resultType !== "pin") {
      throw conflict("INVALID_PIN_REQUEST", "This request is not a PIN request.");
    }

    const now = new Date();
    const replacement = await reserveStockItem({
      db,
      session,
      serviceId: item.serviceId,
      requestId: request._id,
      now,
      replacementForItemId: item._id,
    });
    if (!replacement) {
      throw conflict(
        "OUT_OF_STOCK",
        "No replacement PIN is available in stock for this service.",
      );
    }

    const updatedResult = replacePinResultEntry({
      result: request.result,
      targetItemId: item._id,
      replacement,
    });
    const stockItemIds = Array.isArray(request.stockItemIds)
      ? request.stockItemIds.map((id) =>
          toObjectIdString(id) === toObjectIdString(item._id)
            ? replacement._id
            : id,
        )
      : null;
    const updatedRequest = await db
      .collection("service_requests")
      .findOneAndUpdate(
        { _id: request._id, status: "completed" },
        {
          $set: {
            result: updatedResult,
            ...(toObjectIdString(request.stockItemId) ===
            toObjectIdString(item._id)
              ? { stockItemId: replacement._id }
              : {}),
            ...(stockItemIds ? { stockItemIds } : {}),
            replacementStockItemId: replacement._id,
            pinReplacedAt: now,
            updatedAt: now,
          },
        },
        { session, returnDocument: "after" },
      );

    const updatedItem = await db.collection("pin_stock").findOneAndUpdate(
      { _id: item._id },
      {
        $set: {
          replacedAt: now,
          replacedByItemId: replacement._id,
          faultyReason: cleanReason,
          updatedAt: now,
        },
      },
      { session, returnDocument: "after" },
    );

    await logAudit(
      db,
      {
        actorId: actor.id,
        actorRole: actor.role,
        action: "admin.pin_stock.replaced",
        resourceType: "service_request",
        resourceId: request._id,
        serviceId: item.serviceId,
        metadata: {
          stockItemId: toObjectIdString(item._id),
          replacementStockItemId: toObjectIdString(replacement._id),
          reason: cleanReason,
        },
      },
      session,
    );

    const available = await db
      .collection("pin_stock")
      .countDocuments(
        { serviceId: item.serviceId, status: "available" },
        { session },
      );
    await notifyLowStock({
      db,
      session,
      config,
      serviceId: item.serviceId,
      serviceName: serviceNameForStock(item.serviceId),
      availableCount: available,
      now,
    });

    return {
      item: serializePinStockItem(updatedItem),
      replacement: serializePinStockItem(replacement),
      requestId: toObjectIdString(updatedRequest?._id || request._id),
    };
  });
};

export const refundFaultyPinStockItem = async ({
  db,
  client,
  config,
  logger,
  actor,
  itemId,
  reason,
}) => {
  const cleanReason = cleanText(reason);
  if (!cleanReason) {
    throw badRequest("VALIDATION_ERROR", "A reason is required.");
  }
  return runInTransaction(client, async (session) => {
    const { item, request } = await loadStockAndRequest({
      db,
      itemId,
      session,
    });
    if (item.replacedAt) {
      throw conflict(
        "PIN_ALREADY_REPLACED",
        "A replaced PIN cannot be refunded.",
      );
    }
    const resultPins = Array.isArray(request.result?.pins)
      ? request.result.pins
      : null;
    const isMultiPin = Boolean(resultPins && resultPins.length > 1);
    if (item.refundedAt || request.status === "refunded") {
      const existingRefundReference =
        item.refundReference ||
        request.refundReference ||
        `REFUND-${request._id.toHexString()}${
          isMultiPin ? `-${item._id.toHexString()}` : ""
        }`;
      if (!item.refundedAt) {
        await db.collection("pin_stock").updateOne(
          { _id: item._id },
          {
            $set: {
              refundedAt: item.refundedAt || new Date(),
              refundReference: existingRefundReference,
              faultyReason: item.faultyReason || cleanReason,
              updatedAt: new Date(),
            },
          },
          { session },
        );
      }
      const currentItem = await db
        .collection("pin_stock")
        .findOne({ _id: item._id }, { session });
      const replayBalance = Number.isFinite(item.refundBalanceAfter)
        ? item.refundBalanceAfter
        : request.balanceAfterRefund !== undefined
          ? request.balanceAfterRefund
          : null;
      return {
        replay: true,
        item: serializePinStockItem(currentItem),
        requestId: toObjectIdString(request._id),
        refundReference:
          existingRefundReference || request.refundReference || null,
        balanceAfter: replayBalance,
      };
    }
    if (request.status !== "completed") {
      throw conflict(
        "PIN_REQUEST_NOT_COMPLETED",
        "Only a completed PIN request can be refunded.",
      );
    }

    const now = new Date();
    const refundReference = `REFUND-${request._id.toHexString()}${
      isMultiPin ? `-${item._id.toHexString()}` : ""
    }`;
    const targetItemId = toObjectIdString(item._id);
    const updatedPins = isMultiPin
      ? resultPins.map((entry) =>
          entry && toObjectIdString(entry.stockItemId) === targetItemId
            ? {
                ...entry,
                refunded: true,
                refundedAt: now,
                refundReference,
              }
            : entry,
        )
      : null;
    const allItemsRefunded = Boolean(
      updatedPins && updatedPins.every((entry) => entry?.refunded),
    );
    const parsedUnitPrice = Number(request.unitPrice);
    const refundAmount =
      Number.isFinite(parsedUnitPrice) && parsedUnitPrice > 0
        ? parsedUnitPrice
        : request.amount / (isMultiPin ? resultPins.length : 1);
    const refundIdempotencyKey = isMultiPin
      ? `refund:${request._id.toHexString()}:${item._id.toHexString()}`
      : `refund:${request._id.toHexString()}`;

    const updatedRequest = await db
      .collection("service_requests")
      .findOneAndUpdate(
        { _id: request._id, status: "completed" },
        {
          $set: {
            ...(isMultiPin
              ? {
                  result: { ...request.result, pins: updatedPins },
                  refundReference,
                  refundedAmount:
                    (Number(request.refundedAmount) || 0) + refundAmount,
                  ...(allItemsRefunded
                    ? {
                        status: "refunded",
                        error: { code: "ADMIN_REFUND", message: cleanReason },
                        refundedAt: now,
                      }
                    : {}),
                }
              : {
                  status: "refunded",
                  error: { code: "ADMIN_REFUND", message: cleanReason },
                  refundedAt: now,
                }),
            updatedAt: now,
          },
        },
        { session, returnDocument: "after" },
      );
    if (!updatedRequest) {
      throw conflict(
        "PIN_REQUEST_NOT_COMPLETED",
        "Only a completed PIN request can be refunded.",
      );
    }

    const credit = await creditWallet({
      db,
      session,
      userId: request.userId,
      amount: refundAmount,
      currency: request.currency || "NGN",
      idempotencyKey: refundIdempotencyKey,
      reference: refundReference,
      reason: "refund",
      serviceRequestId: request._id,
      metadata: {
        serviceId: request.serviceId,
        stockItemId: targetItemId,
        ...(isMultiPin ? { partial: !allItemsRefunded } : {}),
      },
      now,
    });

    const fullyUpdatedRequest = await db
      .collection("service_requests")
      .findOneAndUpdate(
        { _id: request._id },
        {
          $set: {
            ...(allItemsRefunded || !isMultiPin
              ? {
                  refundTransactionId: credit.transaction._id,
                  refundReference,
                  balanceAfterRefund: credit.balanceAfter,
                }
              : { balanceAfterRefund: credit.balanceAfter }),
            updatedAt: new Date(),
          },
        },
        { session, returnDocument: "after" },
      );

    const updatedItem = await db.collection("pin_stock").findOneAndUpdate(
      { _id: item._id, status: "sold" },
      {
        $set: {
          refundedAt: now,
          refundReference,
          refundBalanceAfter: credit.balanceAfter,
          faultyReason: cleanReason,
          updatedAt: now,
        },
      },
      { session, returnDocument: "after" },
    );

    await createRequestNotification({
      db,
      session,
      request: fullyUpdatedRequest,
      type: "refunded",
      createdAt: now,
    });

    await logAudit(
      db,
      {
        actorId: actor.id,
        actorRole: actor.role,
        action: "admin.pin_stock.refunded",
        resourceType: "service_request",
        resourceId: request._id,
        serviceId: request.serviceId,
        amount: refundAmount,
        currency: request.currency || "NGN",
        status: allItemsRefunded || !isMultiPin ? "refunded" : "completed",
        metadata: {
          stockItemId: targetItemId,
          reason: cleanReason,
          refundReference,
          refundTransactionId: toObjectIdString(credit.transaction._id),
          ...(isMultiPin
            ? {
                partial: !allItemsRefunded,
                originalAmount: request.amount,
              }
            : {}),
        },
      },
      session,
    );

    return {
      replay: false,
      item: serializePinStockItem(updatedItem),
      requestId: toObjectIdString(request._id),
      refundReference,
      balanceAfter: credit.balanceAfter,
    };
  });
};
