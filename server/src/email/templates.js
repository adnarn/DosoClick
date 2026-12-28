import { redactString } from "../utils/redact.js";

const BRAND_NAME = "DosaClick";

const HTML_ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escape text before interpolating it into an HTML email. */
export const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);

const normalizeAppUrl = (appUrl) =>
  String(appUrl || "http://localhost:3000").replace(/\/+$/, "");

const displayName = (name) => {
  const trimmed = String(name || "").trim();
  return trimmed || "there";
};

const linkFor = (appUrl, path, token) =>
  `${normalizeAppUrl(appUrl)}${path}?token=${encodeURIComponent(token)}`;

const renderLayout = ({ preview, heading, contentHtml, footerText }) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(heading)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
    <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preview)}</span>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f1f5f9;">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="background-color:#2563eb;padding:22px 28px;color:#ffffff;font-size:22px;font-weight:700;letter-spacing:0.2px;">
                ${escapeHtml(BRAND_NAME)}
              </td>
            </tr>
            <tr>
              <td style="padding:28px;font-size:15px;line-height:1.6;color:#0f172a;">
                ${contentHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px;background-color:#f8fafc;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;line-height:1.5;">
                ${escapeHtml(footerText)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

const buttonHtml = ({ href, label }) =>
  `<p style="margin:24px 0;"><a href="${escapeHtml(href)}" style="display:inline-block;background-color:#2563eb;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:8px;">${escapeHtml(label)}</a></p>`;

export const buildVerificationEmail = ({ name, token, appUrl }) => {
  const href = linkFor(appUrl, "/auth/verify-email", token);
  const greeting = displayName(name);
  const subject = "Verify your DosaClick email address";
  const text = `Hi ${greeting},

Please verify your email address for ${BRAND_NAME} by opening this link:
${href}

This link expires in 24 hours and can only be used once.
If you did not create a ${BRAND_NAME} account, you can ignore this email.`;
  const html = renderLayout({
    preview: "Verify your email address for DosaClick.",
    heading: "Verify your email address",
    contentHtml: `<p style="margin:0 0 14px;">Hi ${escapeHtml(greeting)},</p>
<p style="margin:0 0 14px;">Please verify your email address for ${escapeHtml(BRAND_NAME)}.</p>
${buttonHtml({ href, label: "Verify email address" })}
<p style="margin:0 0 10px;color:#475569;">This link expires in 24 hours and can only be used once.</p>
<p style="margin:0;color:#475569;">If you did not create a ${escapeHtml(BRAND_NAME)} account, you can ignore this email.</p>`,
    footerText: `This is an automated message from ${BRAND_NAME}. Please do not reply to this email.`,
  });
  return { subject, html, text };
};

export const buildPasswordResetEmail = ({ name, token, appUrl }) => {
  const href = linkFor(appUrl, "/auth/reset-password", token);
  const greeting = displayName(name);
  const subject = "Reset your DosaClick password";
  const text = `Hi ${greeting},

We received a request to reset your ${BRAND_NAME} password. Open this link to choose a new password:
${href}

This link expires in 24 hours and can only be used once.
If you did not request a password reset, you can ignore this email. Your password will not change.`;
  const html = renderLayout({
    preview: "Reset your DosaClick password.",
    heading: "Reset your password",
    contentHtml: `<p style="margin:0 0 14px;">Hi ${escapeHtml(greeting)},</p>
<p style="margin:0 0 14px;">We received a request to reset your ${escapeHtml(BRAND_NAME)} password.</p>
${buttonHtml({ href, label: "Reset password" })}
<p style="margin:0 0 10px;color:#475569;">This link expires in 24 hours and can only be used once.</p>
<p style="margin:0;color:#475569;">If you did not request a password reset, you can ignore this email. Your password will not change.</p>`,
    footerText: `This is an automated message from ${BRAND_NAME}. Please do not reply to this email.`,
  });
  return { subject, html, text };
};

export const buildRequestCompletedEmail = ({
  name,
  serviceName,
  reference,
  appUrl,
}) => {
  const greeting = displayName(name);
  const safeService = String(serviceName || "service request").trim();
  const safeReference = String(reference || "").trim();
  const dashboardUrl = `${normalizeAppUrl(appUrl)}/`;
  const subject = "Your DosaClick request is complete";
  const text = `Hi ${greeting},

Good news — your ${BRAND_NAME} request for ${safeService}${safeReference ? ` (reference: ${safeReference})` : ""} has been completed.

Sign in to view the status of your request:
${dashboardUrl}`;
  const html = renderLayout({
    preview: "Your DosaClick request is complete.",
    heading: "Request completed",
    contentHtml: `<p style="margin:0 0 14px;">Hi ${escapeHtml(greeting)},</p>
<p style="margin:0 0 14px;">Your ${escapeHtml(BRAND_NAME)} request for <strong>${escapeHtml(safeService)}</strong>${
      safeReference
        ? ` (reference: <strong>${escapeHtml(safeReference)}</strong>)`
        : ""
    } has been completed.</p>
<p style="margin:0 0 14px;color:#475569;">Sign in to view the status of your request.</p>
${buttonHtml({ href: dashboardUrl, label: "Open DosaClick" })}`,
    footerText: `This is an automated message from ${BRAND_NAME}. Please do not reply to this email.`,
  });
  return { subject, html, text };
};

export const buildRequestFailedEmail = ({
  name,
  serviceName,
  reference,
  reason,
  refundReference,
  appUrl,
}) => {
  const greeting = displayName(name);
  const safeService = String(serviceName || "service request").trim();
  const safeReference = String(reference || "").trim();
  const safeReason = reason
    ? redactString(String(reason)).trim().slice(0, 500)
    : "";
  const safeRefundReference = refundReference
    ? redactString(String(refundReference)).trim()
    : "";
  const dashboardUrl = `${normalizeAppUrl(appUrl)}/`;
  const subject = "Your DosaClick request could not be completed";
  const textLines = [
    `Hi ${greeting},`,
    "",
    `Your ${BRAND_NAME} request for ${safeService}${
      safeReference ? ` (reference: ${safeReference})` : ""
    } could not be completed.`,
  ];
  if (safeReason) textLines.push(`Reason: ${safeReason}`);
  if (safeRefundReference) {
    textLines.push(
      `Your wallet has been refunded. Refund reference: ${safeRefundReference}.`,
    );
  } else {
    textLines.push("Your wallet has been refunded.");
  }
  textLines.push("", `Sign in to view your request history: ${dashboardUrl}`);
  const text = textLines.join("\n");
  const reasonHtml = safeReason
    ? `<p style="margin:0 0 14px;"><strong>Reason:</strong> ${escapeHtml(safeReason)}</p>`
    : "";
  const refundHtml = safeRefundReference
    ? `<p style="margin:0 0 14px;color:#475569;">Your wallet has been refunded. Refund reference: <strong>${escapeHtml(safeRefundReference)}</strong>.</p>`
    : `<p style="margin:0 0 14px;color:#475569;">Your wallet has been refunded.</p>`;
  const html = renderLayout({
    preview: "Your DosaClick request could not be completed.",
    heading: "Request could not be completed",
    contentHtml: `<p style="margin:0 0 14px;">Hi ${escapeHtml(greeting)},</p>
<p style="margin:0 0 14px;">Your ${escapeHtml(BRAND_NAME)} request for <strong>${escapeHtml(safeService)}</strong>${
      safeReference
        ? ` (reference: <strong>${escapeHtml(safeReference)}</strong>)`
        : ""
    } could not be completed.</p>
${reasonHtml}
${refundHtml}
${buttonHtml({ href: dashboardUrl, label: "Open DosaClick" })}`,
    footerText: `This is an automated message from ${BRAND_NAME}. Please do not reply to this email.`,
  });
  return { subject, html, text };
};
