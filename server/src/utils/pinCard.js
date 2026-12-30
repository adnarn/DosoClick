import PDFDocument from "pdfkit";

const WAEC_PORTAL_STEPS = [
  "Open the official WAEC results portal.",
  "Enter the Serial number and PIN exactly as shown on this card.",
  "Select the examination year and type, then enter the candidate's examination number.",
  "Submit the form to view the result.",
];

const NECO_TOKEN_STEPS = [
  "Open the official NECO results portal.",
  "Enter the Token exactly as shown on this card.",
  "Select the examination details and enter the candidate's registration number.",
  "Submit the form to view the result.",
];

const NECO_EVERIFY_STEPS = [
  "Open the official NECO e-Verify portal.",
  "Enter the PIN or token exactly as shown on this card.",
  "Follow the prompts and enter the candidate's examination details.",
  "Submit the form to verify the result.",
];

/**
 * Product-specific copy for the four stock-fulfilled examination PIN services.
 * The credential label is shown beside the large monospaced value on the card.
 */
export const PIN_CARD_PRODUCTS = Object.freeze({
  "waec-checker-pin": Object.freeze({
    productName: "WAEC Result Checker PIN",
    credentialLabel: "PIN",
    steps: Object.freeze([
      ...WAEC_PORTAL_STEPS,
      "Each PIN works up to five times on one candidate.",
      "Keep this card private.",
    ]),
  }),
  "waec-verification-pin": Object.freeze({
    productName: "WAEC Verification PIN",
    credentialLabel: "PIN",
    steps: Object.freeze([
      ...WAEC_PORTAL_STEPS,
      "Keep this card private.",
    ]),
  }),
  "neco-token": Object.freeze({
    productName: "NECO Result Token",
    credentialLabel: "Token",
    steps: Object.freeze([
      ...NECO_TOKEN_STEPS,
      "Keep this card private.",
    ]),
  }),
  "neco-everify-pin": Object.freeze({
    productName: "NECO e-Verify PIN",
    credentialLabel: "PIN",
    steps: Object.freeze([
      ...NECO_EVERIFY_STEPS,
      "Keep this card private.",
    ]),
  }),
});

export const getPinCardProduct = (serviceId) =>
  PIN_CARD_PRODUCTS[serviceId] || null;

export const buildPinCardDisclaimer = (brandName) =>
  `Issued by the relevant examination body. ${brandName || "DosaClick"} is a distributor and is not responsible for examinations or results. Keep this card private.`;

const formatCardDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toISOString().slice(0, 10);
};

const fitMonospaceSize = (doc, text, maxWidth, startSize = 24, minSize = 11) => {
  let size = startSize;
  while (
    size > minSize &&
    doc.font("Courier-Bold").fontSize(size).widthOfString(String(text)) >
      maxWidth
  ) {
    size -= 1;
  }
  return size;
};

/**
 * Generate an in-memory PIN card PDF. Single PIN requests produce one page;
 * multi-PIN requests produce one card page per PIN. The returned Buffer is
 * never written to disk by this module.
 */
export const createPinCardPdf = ({
  brandName = "DosaClick",
  product,
  pin = null,
  serial = null,
  pins = null,
  reference,
  date,
}) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 42,
      compress: false,
      info: {
        Title: `${product.productName} card`,
        Author: brandName || "DosaClick",
      },
    });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const cards =
      Array.isArray(pins) && pins.length > 0 ? pins : [{ pin, serial }];

    const drawCard = (card, cardIndex) => {
      const margin = 42;
      const cardX = margin;
      const cardY = margin;
      const cardWidth = doc.page.width - margin * 2;
      const cardHeight = doc.page.height - margin * 2;
      const contentX = cardX + 26;
      const contentWidth = cardWidth - 52;
      const contentBottom = cardY + cardHeight - 24;
      const resolvedBrand = brandName || "DosaClick";

      doc
        .lineWidth(1.5)
        .roundedRect(cardX, cardY, cardWidth, cardHeight, 16)
        .strokeColor("#1f2937")
        .stroke();

      let y = cardY + 28;
      doc
        .fillColor("#111827")
        .font("Helvetica-Bold")
        .fontSize(24)
        .text(resolvedBrand, contentX, y, { width: contentWidth });
      y = doc.y + 6;

      doc
        .fillColor("#2563eb")
        .font("Helvetica-Bold")
        .fontSize(9)
        .text("PIN CARD", contentX, y, {
          width: contentWidth,
          characterSpacing: 1.2,
        });
      if (cards.length > 1) {
        doc.text(
          `Card ${cardIndex + 1} of ${cards.length}`,
          contentX,
          y,
          {
            width: contentWidth,
            align: "right",
          },
        );
      }
      y = doc.y + 8;

      doc
        .fillColor("#111827")
        .font("Helvetica-Bold")
        .fontSize(16)
        .text(product.productName, contentX, y, { width: contentWidth });
      y = doc.y + 12;

      doc
        .moveTo(contentX, y)
        .lineTo(contentX + contentWidth, y)
        .lineWidth(0.8)
        .strokeColor("#d1d5db")
        .stroke();
      y += 18;

      const drawValueBox = (label, value) => {
        const boxHeight = 70;
        doc
          .roundedRect(contentX, y, contentWidth, boxHeight, 8)
          .fillColor("#f3f4f6")
          .fill();
        doc
          .fillColor("#4b5563")
          .font("Helvetica-Bold")
          .fontSize(8.5)
          .text(String(label).toUpperCase(), contentX + 14, y + 10, {
            width: contentWidth - 28,
            characterSpacing: 0.8,
          });
        const maxWidth = contentWidth - 28;
        const fontSize = fitMonospaceSize(doc, value, maxWidth);
        doc
          .fillColor("#111827")
          .font("Courier-Bold")
          .fontSize(fontSize)
          .text(String(value), contentX + 14, y + 27, {
            width: maxWidth,
            lineGap: 1,
          });
        y += boxHeight + 12;
      };

      if (card.serial) {
        drawValueBox("Serial", card.serial);
      }
      drawValueBox(product.credentialLabel, card.pin);

      y += 4;
      doc
        .fillColor("#111827")
        .font("Helvetica-Bold")
        .fontSize(12)
        .text("How to use this card", contentX, y, { width: contentWidth });
      y = doc.y + 8;

      doc.font("Helvetica").fontSize(10).fillColor("#1f2937");
      product.steps.forEach((step, index) => {
        doc.text(`${index + 1}. ${step}`, contentX, y, {
          width: contentWidth,
          lineGap: 2,
        });
        y = doc.y + 4;
      });

      const disclaimer = buildPinCardDisclaimer(resolvedBrand);
      const disclaimerHeight = doc
        .font("Helvetica")
        .fontSize(8)
        .heightOfString(disclaimer, { width: contentWidth, lineGap: 2 });
      const disclaimerY = contentBottom - disclaimerHeight;

      const metaY = Math.max(y + 12, disclaimerY - 58);
      doc
        .fillColor("#4b5563")
        .font("Helvetica")
        .fontSize(9)
        .text(`Reference: ${reference || "—"}`, contentX, metaY, {
          width: contentWidth,
        });
      doc.text(`Date: ${formatCardDate(date)}`, contentX, doc.y + 3, {
        width: contentWidth,
      });

      doc
        .moveTo(contentX, disclaimerY - 12)
        .lineTo(contentX + contentWidth, disclaimerY - 12)
        .lineWidth(0.6)
        .strokeColor("#d1d5db")
        .stroke();

      doc
        .fillColor("#4b5563")
        .font("Helvetica")
        .fontSize(8)
        .text(disclaimer, contentX, disclaimerY, {
          width: contentWidth,
          lineGap: 2,
        });
    };

    try {
      cards.forEach((card, index) => {
        if (index > 0) doc.addPage();
        drawCard(card, index);
      });
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
