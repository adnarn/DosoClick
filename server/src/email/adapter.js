/**
 * Email transport adapter.
 *
 * Implementations must expose a single `sendEmail({ to, subject, html, text })`
 * method that resolves when the email has been handed off to the transport.
 *
 * Never log the token itself — only metadata such as recipient and type.
 */
export const consoleEmailAdapter = {
  async sendEmail({ to, subject, html, text }) {
    // eslint-disable-next-line no-console
    console.log("[EMAIL ADAPTER]");
    // eslint-disable-next-line no-console
    console.log(`To: ${to}`);
    // eslint-disable-next-line no-console
    console.log(`Subject: ${subject}`);
    // eslint-disable-next-line no-console
    console.log(`Body: ${text || html}`);
    // eslint-disable-next-line no-console
    console.log("[/EMAIL ADAPTER]");
    return { accepted: [{ address: to }] };
  },
};

export const createEmailAdapter = ({ mode = "console" } = {}) => {
  if (mode === "console") return consoleEmailAdapter;
  throw new Error(`Unsupported email mode: ${mode}`);
};
