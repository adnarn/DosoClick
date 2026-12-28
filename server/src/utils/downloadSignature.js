import crypto from "node:crypto";

export const DOWNLOAD_LINK_TTL_MS = 15 * 60 * 1000;

export const createDownloadSignature = ({
  filename,
  userId,
  expiry,
  secret,
}) =>
  crypto
    .createHmac("sha256", secret)
    .update(`${userId}\n${filename}\n${expiry}`)
    .digest("hex");

export const validateDownloadExpiry = (expiry, now = Date.now()) => {
  if (
    typeof expiry !== "string" ||
    !/^\d+$/.test(expiry) ||
    !Number.isSafeInteger(Number(expiry))
  ) {
    return "INVALID_SIGNATURE";
  }

  const timestamp = Number(expiry);
  if (timestamp <= now) return "EXPIRED_SIGNATURE";
  if (timestamp > now + DOWNLOAD_LINK_TTL_MS) return "INVALID_SIGNATURE";
  return null;
};

export const verifyDownloadSignature = ({
  signature,
  filename,
  userId,
  expiry,
  secret,
}) => {
  if (typeof signature !== "string" || !/^[a-f\d]{64}$/i.test(signature)) {
    return false;
  }

  const expected = createDownloadSignature({
    filename,
    userId,
    expiry,
    secret,
  });
  return crypto.timingSafeEqual(
    Buffer.from(signature, "hex"),
    Buffer.from(expected, "hex"),
  );
};
