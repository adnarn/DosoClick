import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { FORM_UPLOAD_TYPES, MAX_FORM_UPLOAD_BYTES } from "../config/programmeForms.js";

const routeDir = path.dirname(fileURLToPath(import.meta.url));
const configuredUploadRoot = process.env.UPLOAD_DIR?.trim();
export const UPLOAD_ROOT = configuredUploadRoot
  ? path.resolve(configuredUploadRoot)
  : path.resolve(routeDir, "..", "..", "uploads");
export const FORM_UPLOAD_DIR = path.join(UPLOAD_ROOT, "forms");

const STORED_FILENAME_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$/i;

const SAFE_RETENTION_DAYS = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const cutoffDate = (now, days) =>
  new Date(new Date(now).getTime() - days * 24 * 60 * 60 * 1000);

export const ensureFormUploadDir = async () => {
  await fs.promises.mkdir(FORM_UPLOAD_DIR, { recursive: true });
  return FORM_UPLOAD_DIR;
};

export const resolveFormUploadPath = (
  storedName,
  uploadDir = FORM_UPLOAD_DIR,
) => {
  if (
    typeof storedName !== "string" ||
    !STORED_FILENAME_PATTERN.test(storedName)
  ) {
    return null;
  }
  const baseDir = path.resolve(uploadDir);
  const resolved = path.resolve(baseDir, storedName);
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

export const validateUploadedFile = (file) => {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    return { error: "Upload a non-empty file." };
  }
  if (file.buffer.length > MAX_FORM_UPLOAD_BYTES) {
    return { error: "Files must be 5 MB or smaller." };
  }

  const extension = path.extname(file.originalname || "").toLowerCase();
  const typeConfig = FORM_UPLOAD_TYPES[extension];
  if (!typeConfig) {
    return { error: "Only PDF, JPG, and PNG files are allowed." };
  }

  const mimeType = String(file.mimetype || "").toLowerCase();
  if (
    mimeType &&
    mimeType !== "application/octet-stream" &&
    !typeConfig.mimeTypes.includes(mimeType)
  ) {
    return { error: "The file type does not match the allowed PDF, JPG, or PNG format." };
  }

  if (!typeConfig.matchesSignature(file.buffer)) {
    return { error: "The file contents do not match a valid PDF, JPG, or PNG file." };
  }

  return {
    normalizedExtension: typeConfig.normalizedExtension,
    mimeType: typeConfig.mimeTypes[0],
    size: file.buffer.length,
    sha256: crypto.createHash("sha256").update(file.buffer).digest("hex"),
  };
};

export const writeFormUploadFile = async (buffer, normalizedExtension) => {
  await ensureFormUploadDir();
  const storedName = `${crypto.randomUUID()}${normalizedExtension}`;
  const storedPath = resolveFormUploadPath(storedName);
  if (!storedPath) {
    throw new Error("Unable to allocate a private upload path.");
  }
  await fs.promises.writeFile(storedPath, buffer, { flag: "wx" });
  return { storedName, storedPath };
};

export const removeFormUploadFiles = async (
  storedNames = [],
  uploadDir = FORM_UPLOAD_DIR,
) => {
  await Promise.all(
    storedNames.map(async (storedName) => {
      const filePath = resolveFormUploadPath(storedName, uploadDir);
      if (!filePath) return;
      try {
        await fs.promises.rm(filePath, { force: true });
      } catch {
        // Cleanup is best-effort and must not mask the original error.
      }
    }),
  );
};

export const serializeFormUploads = (uploads = []) =>
  (uploads || []).map((upload) => ({
    id: upload.id?.toString?.() || String(upload.id || ""),
    fieldKey: upload.fieldKey,
    mimeType: upload.mimeType,
    size: upload.size,
    sensitive: Boolean(upload.sensitive),
    deleted: Boolean(upload.deletedAt),
    createdAt: upload.createdAt || null,
    downloadUrl: upload.deletedAt
      ? null
      : `/api/forms/uploads/${upload.id?.toString?.() || upload.id}`,
  }));

/**
 * Delete programme form uploads after their retention window. Sensitive files
 * use the shorter sensitive retention window; all other files use the upload
 * retention window. The request's masked field marker is updated at the same
 * time so listings and receipts can never imply the file is still available.
 */
export const deleteExpiredFormUploads = async (
  db,
  {
    uploadRetentionDays = 30,
    sensitiveRetentionDays = 3,
    now = new Date(),
    uploadDir = FORM_UPLOAD_DIR,
  } = {},
) => {
  const allDays = SAFE_RETENTION_DAYS(uploadRetentionDays, 30);
  const sensitiveDays = SAFE_RETENTION_DAYS(sensitiveRetentionDays, 3);
  const oldestCutoff = cutoffDate(now, Math.min(allDays, sensitiveDays));
  const uploadCutoff = cutoffDate(now, allDays);
  const sensitiveCutoff = cutoffDate(now, sensitiveDays);

  const docs = await db
    .collection("service_requests")
    .find({
      formUploads: { $exists: true, $ne: [] },
      createdAt: { $lte: oldestCutoff },
    })
    .project({
      _id: 1,
      createdAt: 1,
      maskedInputs: 1,
      formUploads: 1,
    })
    .toArray();

  let deletedCount = 0;

  for (const doc of docs) {
    let changed = false;
    let maskedChanged = false;
    const trigger = doc.createdAt ? new Date(doc.createdAt) : null;
    if (!trigger || Number.isNaN(trigger.getTime())) continue;

    const maskedInputs = { ...(doc.maskedInputs || {}) };
    const nextUploads = [];

    for (const upload of doc.formUploads || []) {
      if (upload.deletedAt) {
        nextUploads.push(upload);
        continue;
      }
      const cutoff = upload.sensitive ? sensitiveCutoff : uploadCutoff;
      const createdAt = upload.createdAt ? new Date(upload.createdAt) : trigger;
      if (!createdAt || Number.isNaN(createdAt.getTime()) || createdAt > cutoff) {
        nextUploads.push(upload);
        continue;
      }

      const filePath = resolveFormUploadPath(upload.storedName, uploadDir);
      if (filePath) {
        try {
          await fs.promises.rm(filePath, { force: true });
        } catch {
          // Still mark the upload deleted so it is not served again.
        }
      }

      const uploadId = upload.id?.toString?.() || String(upload.id || "");
      nextUploads.push({ ...upload, deletedAt: new Date(now) });
      changed = true;
      deletedCount += 1;

      if (upload.fieldKey) {
        maskedInputs[upload.fieldKey] = upload.sensitive
          ? {
              encrypted: true,
              redacted: true,
              masked: "[REDACTED]",
              redactOnDisplay: true,
              fileField: true,
              uploadId,
            }
          : {
              encrypted: false,
              deleted: true,
              masked: "[FILE DELETED]",
              fileField: true,
              uploadId,
            };
        maskedChanged = true;
      }
    }

    if (!changed) continue;
    const update = {
      formUploads: nextUploads,
      updatedAt: new Date(now),
    };
    if (maskedChanged) update.maskedInputs = maskedInputs;
    await db
      .collection("service_requests")
      .updateOne({ _id: doc._id }, { $set: update });
  }

  return deletedCount;
};
