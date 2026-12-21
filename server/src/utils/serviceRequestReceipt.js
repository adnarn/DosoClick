import { createServiceRequestReference } from "../services/serviceRequests.js";
import { displayServiceInputs } from "./encryption.js";

const sanitizePdfText = (value) =>
  String(value ?? "—")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/\s{2,}/g, " ")
    .trim();

const escapePdfText = (value) =>
  sanitizePdfText(value).replace(/[\\()]/g, "\\$&");

const wrapText = (value, width = 88) => {
  const text = sanitizePdfText(value);
  const lines = [];
  let remainder = text;

  while (remainder.length > width) {
    let breakAt = remainder.lastIndexOf(" ", width);
    if (breakAt <= 0) breakAt = width;
    lines.push(remainder.slice(0, breakAt));
    remainder = remainder.slice(breakAt).trimStart();
  }

  lines.push(remainder);
  return lines;
};

const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toISOString();
};

const formatAmount = (amount, currency) => {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount)) return `— ${currency || "NGN"}`;
  return `${numericAmount.toLocaleString("en-NG")} ${currency || "NGN"}`;
};

const makeReceiptLines = (request) => {
  const maskedInputs = displayServiceInputs(request.maskedInputs || {});
  const inputLines = Object.entries(maskedInputs).map(
    ([name, value]) => `  ${name}: ${value}`,
  );
  const failureReason =
    request.rejectionReason ||
    request.failureReason ||
    request.error?.message ||
    "None";
  const lines = [
    "DosaClick Service Request Receipt",
    "",
    `Reference: ${request.reference || request.providerReference || createServiceRequestReference(request._id)}`,
    `Service: ${request.serviceName || "—"}`,
    `Status: ${request.status || "unknown"}`,
    `Amount: ${formatAmount(request.amount, request.currency)}`,
    `Created: ${formatDate(request.createdAt)}`,
    `Updated: ${formatDate(request.updatedAt)}`,
    "",
    "Submitted inputs (masked):",
    ...(inputLines.length > 0 ? inputLines : ["  None"]),
    `Failure reason: ${failureReason}`,
  ];

  return lines.flatMap((line) => wrapText(line));
};

export const createServiceRequestReceiptPdf = (request) => {
  const content = [
    "BT",
    "/F1 12 Tf",
    "50 750 Td",
    "16 TL",
    ...makeReceiptLines(request).map(
      (line) => `(${escapePdfText(line)}) Tj T*`,
    ),
    "ET",
  ].join("\n");

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    `<< /Length ${Buffer.byteLength(content, "ascii")} >>\nstream\n${content}\nendstream`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "ascii"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });

  const crossReferenceOffset = Buffer.byteLength(pdf, "ascii");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${crossReferenceOffset}\n%%EOF\n`;

  return Buffer.from(pdf, "ascii");
};
