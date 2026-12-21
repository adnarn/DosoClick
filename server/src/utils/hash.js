import crypto from "node:crypto";

const isPasswordField = (field) =>
  field?.type === "password" ||
  field?.validation === "password" ||
  /password/i.test(String(field?.name || ""));

const isPinOrSerialField = (field) =>
  /(^|[^a-z])(pin|serial)(?=$|[^a-z])/i.test(
    String(field?.name || "").replace(/([a-z0-9])([A-Z])/g, "$1 $2"),
  );

/**
 * Deterministic salted hash (HMAC-SHA256 keyed with a server-side secret) for
 * duplicate detection without storing raw identifiers. Same identifier and
 * same server secret produce the same hash; the raw value cannot be recovered.
 */
export const hashSensitiveValue = (value, secret) => {
  if (!secret) {
    throw new Error("Identifier hash secret is not configured.");
  }
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  return crypto.createHmac("sha256", secret).update(raw).digest("hex");
};

export const hashServiceInputs = (inputs = [], normalizedValues = {}, secret) => {
  const hashes = {};

  (inputs || []).forEach((field) => {
    if (
      !field?.sensitive ||
      isPasswordField(field) ||
      isPinOrSerialField(field)
    ) {
      return;
    }
    const value = normalizedValues?.[field.name];
    if (!value) return;
    hashes[field.name] = hashSensitiveValue(value, secret);
  });

  return hashes;
};
