/**
 * Mask identifiers (NIN, BVN, phone) showing only the first 2 and last 2
 * characters. Used for stored values, results, audit logs, and log output.
 */
export const maskIdentifier = (value) => {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (raw.length <= 4) return "*".repeat(raw.length);

  const visibleStart = raw.length >= 8 ? 2 : 1;
  const visibleEnd = 2;
  const hiddenLength = Math.max(1, raw.length - visibleStart - visibleEnd);

  return `${raw.slice(0, visibleStart)}${"*".repeat(hiddenLength)}${raw.slice(
    -visibleEnd,
  )}`;
};

const isPasswordField = (field) =>
  field?.type === "password" ||
  field?.validation === "password" ||
  /password/i.test(String(field?.name || ""));

const isSensitiveField = (field) =>
  Boolean(field?.sensitive || isPasswordField(field));

/**
 * Build masked inputs for storage. Any field marked `sensitive` (and any
 * password field) in the catalogue is masked; others are kept as strings.
 */
export const maskServiceInputs = (inputs = [], normalizedValues = {}) => {
  const masked = {};

  (inputs || []).forEach((field) => {
    const value = normalizedValues?.[field.name];
    if (value === undefined || value === null || value === "") return;
    masked[field.name] = isPasswordField(field)
      ? "[REDACTED]"
      : isSensitiveField(field)
        ? maskIdentifier(value)
        : String(value);
  });

  return masked;
};
