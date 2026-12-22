const safeErrorMeta = (error) => ({
  errorName: error?.name || "Error",
  ...(Number.isInteger(error?.status) ? { status: error.status } : {}),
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
