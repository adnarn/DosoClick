import crypto from "node:crypto";

import { logAudit } from "../services/audit.js";
import { forbidden } from "./errors.js";

const getDataKey = (fieldEncryptionKey) => {
  if (
    typeof fieldEncryptionKey !== "string" ||
    Buffer.byteLength(fieldEncryptionKey, "utf8") !== 32
  ) {
    throw new Error("FIELD_ENCRYPTION_KEY must be exactly 32 bytes.");
  }
  return Buffer.from(fieldEncryptionKey, "utf8");
};

export const decryptValue = (encrypted, fieldEncryptionKey) => {
  const key = getDataKey(fieldEncryptionKey);
  const iv = Buffer.from(encrypted.iv, "base64");
  const data = Buffer.from(encrypted.data, "base64");
  const authTag = Buffer.from(encrypted.authTag, "base64");

  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error("Invalid encrypted field format.");
  }

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString(
    "utf8",
  );
};

/** Encrypt a string value using AES-256-GCM and a fresh IV for each value. */
export const encryptValue = (value, fieldEncryptionKey) => {
  const key = getDataKey(fieldEncryptionKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([
    cipher.update(String(value), "utf8"),
    cipher.final(),
  ]);
  return {
    iv: iv.toString("base64"),
    data: data.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
  };
};

/** Mask/redact a value for display (show first 2 + last 2 chars). */
export const maskIdentifier = (value) => {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (raw.length <= 4) return "*".repeat(raw.length);
  const visibleStart = raw.length >= 8 ? 2 : 1;
  const visibleEnd = 2;
  const hiddenLength = Math.max(1, raw.length - visibleStart - visibleEnd);
  return `${raw.slice(0, visibleStart)}${"*".repeat(hiddenLength)}${raw.slice(-visibleEnd)}`;
};

const isPasswordField = (field) =>
  field?.type === "password" ||
  field?.validation === "password" ||
  /password/i.test(String(field?.name || ""));

/**
 * Sensitive fields are encrypted and masked. Any password field is always
 * treated as sensitive, even if a schema forgets to set the flag.
 */
export const isSensitiveField = (field) =>
  Boolean(field?.sensitive || isPasswordField(field));

export const maskSensitiveValue = (field, value) =>
  isPasswordField(field) ? "[REDACTED]" : maskIdentifier(value);

/** Store sensitive values encrypted and non-sensitive values masked. */
export const maskServiceInputs = (
  inputs,
  normalizedValues,
  fieldEncryptionKey,
) => {
  const result = {};

  (inputs || []).forEach((field) => {
    const value = normalizedValues ? normalizedValues[field.name] : undefined;
    if (value === undefined || value === null || value === "") return;
    if (isSensitiveField(field)) {
      result[field.name] = {
        encrypted: true,
        masked: maskSensitiveValue(field, value),
        ...(isPasswordField(field) ? { redactOnDisplay: true } : {}),
        ...encryptValue(String(value), fieldEncryptionKey),
      };
    } else {
      result[field.name] = { encrypted: false, masked: String(value) };
    }
  });

  return result;
};

/** Mask a stored value for UI summaries and history. */
export const maskDisplayValue = (value) => {
  if (
    typeof value === "object" &&
    value !== null &&
    "iv" in value &&
    "data" in value
  ) {
    return value.masked || "*** encrypted ***";
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "masked" in value
  ) {
    return String(value.masked);
  }
  return maskIdentifier(value);
};

export const displayServiceInputs = (storedInputs = {}) =>
  Object.fromEntries(
    Object.entries(storedInputs).map(([name, value]) => [
      name,
      value?.redactOnDisplay || /password/i.test(name)
        ? "[REDACTED]"
        : maskDisplayValue(value),
    ]),
  );

/**
 * Decrypt request fields only for its assigned staff member or an admin.
 * Each sensitive field decryption is audited before plaintext is produced.
 */
export const decryptServiceInputs = async ({
  db,
  request,
  actor,
  inputs,
  fieldEncryptionKey,
}) => {
  const isAdmin = actor?.role === "admin";
  const isAssignedStaff =
    actor?.role === "staff" &&
    request?.claimedBy?.toString() === actor?.id?.toString();
  if (!isAdmin && !isAssignedStaff) {
    throw forbidden(
      "FORBIDDEN",
      "Only the assigned staff member or an admin can decrypt request inputs.",
    );
  }

  const decrypted = {};
  for (const field of inputs || []) {
    const stored = request?.maskedInputs?.[field.name];
    if (!stored) continue;

    if (stored.encrypted) {
      if (stored.redacted || !stored.iv || !stored.data || !stored.authTag) {
        decrypted[field.name] = stored.masked || "[REDACTED]";
        continue;
      }
      await logAudit(db, {
        actorId: actor.id,
        actorRole: actor.role,
        action: "service.input_decrypted",
        resourceType: "service_request",
        resourceId: request._id,
        serviceId: request.serviceId,
        metadata: { fieldName: field.name },
      });
      decrypted[field.name] = decryptValue(stored, fieldEncryptionKey);
    } else if (stored.masked !== undefined) {
      decrypted[field.name] = stored.masked;
    } else {
      decrypted[field.name] = String(stored);
    }
  }

  return decrypted;
};
