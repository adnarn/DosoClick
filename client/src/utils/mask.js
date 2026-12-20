/**
 * Mask sensitive identifiers (NIN, BVN) before showing them in summaries,
 * results, or service history. Only the first 2 and last 2 characters remain
 * visible.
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
 * Return a display-safe copy of form values. Fields marked `sensitive` are
 * masked; everything else is kept as-is.
 */
export const maskFields = (inputs = [], values = {}) => {
  const masked = {};

  (inputs || []).forEach((field) => {
    const value = values?.[field.name];
    if (value === undefined || value === null) return;
    masked[field.name] = field.sensitive
      ? maskIdentifier(value)
      : String(value);
  });

  return masked;
};
