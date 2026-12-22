import { redactString } from "../utils/redact.js";

const safeErrorMeta = (error) => ({
  errorName: error?.name || "Error",
  ...(Number.isInteger(error?.status) ? { status: error.status } : {}),
  ...(typeof error?.providerCode === "string" && error.providerCode
    ? { providerCode: redactString(error.providerCode).slice(0, 80) }
    : {}),
  ...(typeof error?.providerMessage === "string" && error.providerMessage
    ? {
        providerMessage: redactString(error.providerMessage).slice(0, 300),
      }
    : {}),
});

/**
 * Send an email without allowing transport failures to escape to business
 * flows. Failures are logged with safe metadata only (never message bodies,
 * tokens, PINs, or verification codes).
 */
export const sendEmailSafely = async ({
  emailAdapter,
  logger,
  type,
  to,
  message,
  metadata = {},
}) => {
  try {
    if (!emailAdapter || typeof emailAdapter.sendEmail !== "function") {
      throw new Error("Email adapter is not configured.");
    }
    await emailAdapter.sendEmail({ to, ...message });
    return true;
  } catch (error) {
    logger?.error?.("Email delivery failed", {
      type,
      recipient: to,
      ...metadata,
      ...safeErrorMeta(error),
    });
    return false;
  }
};
