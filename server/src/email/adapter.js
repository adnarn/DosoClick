const RESEND_EMAILS_ENDPOINT = "https://api.resend.com/emails";

/**
 * Email transport adapter.
 *
 * Implementations expose a single `sendEmail({ to, subject, html, text })`
 * method that resolves when the email has been handed off to the transport.
 *
 * Never log the token itself — only metadata such as recipient and type.
 */
export const consoleEmailAdapter = {
  async sendEmail({ to, subject }) {
    // eslint-disable-next-line no-console
    console.log("[EMAIL ADAPTER]");
    // eslint-disable-next-line no-console
    console.log(`To: ${to}`);
    // eslint-disable-next-line no-console
    console.log(`Subject: ${subject}`);
    // eslint-disable-next-line no-console
    console.log("Body: [omitted to avoid logging verification codes or links]");
    // eslint-disable-next-line no-console
    console.log("[/EMAIL ADAPTER]");
    return { accepted: [{ address: to }] };
  },
};

export const createResendEmailAdapter = ({
  apiKey = "",
  from = "",
  fetchImpl,
} = {}) => {
  const normalizedApiKey = String(apiKey || "").trim();
  const normalizedFrom = String(from || "").trim();
  if (!normalizedApiKey) {
    throw new Error("RESEND_API_KEY is required for the Resend email adapter.");
  }
  if (!normalizedFrom) {
    throw new Error("EMAIL_FROM is required for the Resend email adapter.");
  }

  const sendEmail = async ({ to, subject, html, text }) => {
    if (!to || !subject || (!html && !text)) {
      throw new Error("Email recipient, subject, and content are required.");
    }

    const fetchFn =
      fetchImpl || ((...args) => globalThis.fetch(...args));
    if (typeof fetchFn !== "function") {
      throw new Error("Fetch is unavailable for the Resend email adapter.");
    }

    let response;
    try {
      response = await fetchFn(RESEND_EMAILS_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${normalizedApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: normalizedFrom,
          to,
          subject,
          html,
          text,
        }),
      });
    } catch {
      const networkError = new Error("Resend email request failed.");
      networkError.name = "ResendNetworkError";
      throw networkError;
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const error = new Error(
        `Resend email request failed with status ${response.status}.`,
      );
      error.name = "ResendRequestError";
      error.status = response.status;
      if (typeof payload?.name === "string" && payload.name.trim()) {
        error.providerCode = payload.name.trim().slice(0, 80);
      }
      if (typeof payload?.message === "string" && payload.message.trim()) {
        error.providerMessage = payload.message.trim().slice(0, 300);
      }
      throw error;
    }

    return {
      id: payload?.id || null,
      accepted: Array.isArray(to)
        ? to.map((address) => ({ address }))
        : [{ address: to }],
    };
  };

  return { sendEmail };
};

export const createEmailAdapter = ({
  provider,
  mode,
  emailProvider,
  apiKey,
  resendApiKey,
  from,
  emailFrom,
  fetchImpl,
} = {}) => {
  const selected = String(
    provider || emailProvider || mode || "console",
  )
    .trim()
    .toLowerCase();

  if (selected === "console") return consoleEmailAdapter;
  if (selected === "resend") {
    return createResendEmailAdapter({
      apiKey: apiKey ?? resendApiKey,
      from: from ?? emailFrom,
      fetchImpl,
    });
  }
  throw new Error(`Unsupported email provider: ${selected}`);
};
