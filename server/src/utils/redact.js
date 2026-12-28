import { maskIdentifier } from "./mask.js";

const ELEVEN_DIGITS = /(?<!\d)(\d{11})(?!\d)/g;
const INTERNATIONAL_PHONE = /(?<!\d)(\+234\d{10})(?!\d)/g;

const SENSITIVE_KEY_TOKENS = [
  "password",
  "passwd",
  "secret",
  "token",
  "authorization",
  "cookie",
  "signature",
  "apikey",
  "pin",
];

const isSensitiveKey = (key) => {
  const normalized = String(key ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (!normalized) return false;
  if (
    normalized === "nin" ||
    normalized === "bvn" ||
    normalized === "phone" ||
    normalized === "msisdn" ||
    normalized === "phonenumber" ||
    normalized === "telephone"
  ) {
    return true;
  }
  return SENSITIVE_KEY_TOKENS.some((token) => normalized.includes(token));
};

/** Mask raw 11-digit identifiers and phone numbers inside strings. */
export const redactString = (value) => {
  const text = String(value ?? "");
  return text
    .replace(INTERNATIONAL_PHONE, (match) => maskIdentifier(match))
    .replace(ELEVEN_DIGITS, (match) => maskIdentifier(match));
};

/**
 * Recursively redact sensitive keys and NIN/BVN/phone patterns before logging.
 */
export const redactForLog = (value, seen = new WeakSet(), depth = 0) => {
  if (depth > 8) return "[MaxDepth]";
  if (value === null || value === undefined) return value;

  if (typeof value === "string") return redactString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function") return "[Function]";

  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return "[Buffer]";

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message || ""),
      ...(value.code ? { code: value.code } : {}),
    };
  }

  if (typeof value === "object") {
    if (
      value._bsontype === "ObjectId" ||
      value.constructor?.name === "ObjectId"
    ) {
      return value.toString();
    }

    if (seen.has(value)) return "[Circular]";
    seen.add(value);

    if (Array.isArray(value)) {
      return value.map((entry) => redactForLog(entry, seen, depth + 1));
    }

    const output = {};
    Object.entries(value).forEach(([key, entryValue]) => {
      if (isSensitiveKey(key)) {
        output[key] = "[REDACTED]";
      } else {
        output[key] = redactForLog(entryValue, seen, depth + 1);
      }
    });
    return output;
  }

  return String(value);
};
