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

/**
 * Build masked inputs for storage. Any field marked `sensitive` in the
 * catalogue is masked; everything else is kept as a string.
 */
export const maskServiceInputs = (inputs = [], normalizedValues = {}) => {
  const masked = {};

  (inputs || []).forEach((field) => {
    const value = normalizedValues?.[field.name];
    if (value === undefined || value === null || value === "") return;
    const password =
      field.type === "password" || /password/i.test(String(field.name || ""));
    masked[field.name] = password
      ? "[REDACTED]"
      : field.sensitive
        ? maskIdentifier(value)
        : String(value);
  });

  return masked;
};
