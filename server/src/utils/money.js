const NAIRA_AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;

export const nairaToKobo = (amount) => {
  if (typeof amount === "number") {
    if (!Number.isFinite(amount) || amount < 0) return null;
    amount = amount.toString();
  }
  if (typeof amount !== "string" || !NAIRA_AMOUNT_PATTERN.test(amount)) {
    return null;
  }

  const [wholeNaira, fraction = ""] = amount.split(".");
  const kobo =
    BigInt(wholeNaira) * 100n + BigInt(fraction.padEnd(2, "0") || "0");
  if (kobo > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(kobo);
};

/**
 * Parse a verified Monnify amount strictly. The verification endpoint returns
 * `amountPaid` as a decimal string (for example "1000.50"), though a finite
 * number is also accepted. Only positive amounts with at most two decimal
 * places are valid. The result is integer kobo, the ledger's storage unit, so
 * no floating-point rounding is involved.
 */
export const parseVerifiedNairaAmount = (amount) => {
  const kobo = nairaToKobo(amount);
  return kobo !== null && kobo > 0 ? kobo : null;
};

export const koboToNaira = (kobo) => {
  if (!Number.isSafeInteger(kobo)) {
    throw new TypeError("Kobo amount must be a safe integer.");
  }
  return kobo / 100;
};

export const formatKobo = (kobo) => {
  if (!Number.isSafeInteger(kobo)) {
    throw new TypeError("Kobo amount must be a safe integer.");
  }
  const naira = Math.floor(kobo / 100);
  const koboRemainder = kobo % 100;
  return koboRemainder === 0
    ? String(naira)
    : `${naira}.${String(koboRemainder).padStart(2, "0")}`;
};
