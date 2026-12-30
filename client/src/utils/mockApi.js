/**
 * Obviously fake data used only when VITE_USE_MOCK=true for pure-frontend demos.
 * Mirrors the real backend API contract. Nothing in this file is real customer,
 * account, or financial data.
 */

import {
  MAX_PIN_PURCHASE_QUANTITY,
  NIMC_DISABLED_REASON,
  STOCK_SERVICE_IDS,
  getBulkServiceDefinition,
  getServiceById,
  isNimcService,
  isServiceAvailable,
  isStockService,
  parsePinPurchaseQuantity,
  services,
} from "@/config/services";
import { validateServiceInputs, hasValidationErrors } from "@/config/serviceValidation";
import { executeProviderOperation } from "@/services/providers";
import { ApiError } from "@/api/errors";
import { maskFields } from "@/utils/mask";

export const DEMO_TOKEN = "demo-access-token-not-a-real-credential";

export const DEMO_USER = Object.freeze({
  id: "demo-user-001",
  name: "Demo Admin",
  email: "demo@dosaclick.local",
  role: "admin",
  emailVerified: true,
  createdAt: "2026-01-01T09:00:00.000Z",
});

export const DEMO_WALLET = Object.freeze({
  balance: 48250,
  currency: "NGN",
  updatedAt: "2026-01-05T09:00:00.000Z",
});

const INITIAL_DEMO_TRANSACTIONS = [
  {
    id: "demo-tx-101",
    type: "debit",
    reason: "service_purchase",
    title: "Data bundle — Demo 2GB",
    amount: 1500,
    currency: "NGN",
    balanceBefore: 49750,
    balanceAfter: 48250,
    status: "completed",
    reference: "MOCK-DEBIT-101",
    createdAt: "2026-01-05T08:30:00.000Z",
  },
  {
    id: "demo-tx-102",
    type: "debit",
    reason: "service_purchase",
    title: "Phone verification — Sample",
    amount: 500,
    currency: "NGN",
    balanceBefore: 50250,
    balanceAfter: 49750,
    status: "completed",
    reference: "MOCK-DEBIT-102",
    createdAt: "2026-01-04T16:10:00.000Z",
  },
  {
    id: "demo-tx-103",
    type: "credit",
    reason: "wallet_funding",
    title: "Wallet funding — Fake deposit",
    amount: 50250,
    currency: "NGN",
    balanceBefore: 0,
    balanceAfter: 50250,
    status: "completed",
    reference: "MOCK-FUND-103",
    createdAt: "2026-01-03T11:00:00.000Z",
  },
];

const INITIAL_DEMO_NOTIFICATIONS = [
  {
    id: "demo-notification-1",
    type: "completed",
    title: "Request completed",
    body: "NIN Verification - nin: 12*******01",
    requestId: "demo-request-100",
    serviceId: "nin-verification",
    readAt: null,
    createdAt: "2026-01-05T09:00:00.000Z",
  },
];

let mockWalletBalance = DEMO_WALLET.balance;
let mockTransactions = [...INITIAL_DEMO_TRANSACTIONS];
let mockWalletAccount = null;
let mockHistory = [];
let mockNotifications = INITIAL_DEMO_NOTIFICATIONS.map((item) => ({ ...item }));
const mockIdempotency = new Map();

const MOCK_PIN_STOCK_LOW_THRESHOLD = 2;
const MOCK_STOCK_SERIAL_REQUIRED = new Set([
  "waec-checker-pin",
  "waec-verification-pin",
]);
const MOCK_PIN_CARD_PRODUCTS = {
  "waec-checker-pin": {
    productName: "WAEC Result Checker PIN",
    credentialLabel: "PIN",
    steps: [
      "Open the official WAEC results portal.",
      "Enter the Serial number and PIN exactly as shown on this card.",
      "Select the examination year and type, then enter the candidate's examination number.",
      "Submit the form to view the result.",
      "Each PIN works up to five times on one candidate.",
    ],
  },
  "waec-verification-pin": {
    productName: "WAEC Verification PIN",
    credentialLabel: "PIN",
    steps: [
      "Open the official WAEC results portal.",
      "Enter the Serial number and PIN exactly as shown on this card.",
      "Select the examination year and type, then enter the candidate's examination number.",
      "Submit the form to view the result.",
    ],
  },
  "neco-token": {
    productName: "NECO Result Token",
    credentialLabel: "Token",
    steps: [
      "Open the official NECO results portal.",
      "Enter the Token exactly as shown on this card.",
      "Select the examination details and enter the candidate's registration number.",
      "Submit the form to view the result.",
    ],
  },
  "neco-everify-pin": {
    productName: "NECO e-Verify PIN",
    credentialLabel: "PIN",
    steps: [
      "Open the official NECO e-Verify portal.",
      "Enter the PIN or token exactly as shown on this card.",
      "Follow the prompts and enter the candidate's examination details.",
      "Submit the form to verify the result.",
    ],
  },
};
const MOCK_BRAND_NAME = "DosaClick";

const escapeMockPdfText = (value) =>
  String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/\s{2,}/g, " ")
    .trim()
    .replace(/[\\()]/g, "\\$&");

const buildMockPinCardPdf = ({
  product,
  pin = null,
  serial = null,
  pins = null,
  reference,
  date,
}) => {
  const cards =
    Array.isArray(pins) && pins.length > 0 ? pins : [{ pin, serial }];
  const pageIds = cards.map((_, index) => 4 + index * 2);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${cards.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  cards.forEach((card, index) => {
    const lines = [
      MOCK_BRAND_NAME,
      "PIN CARD",
      ...(cards.length > 1 ? [`CARD ${index + 1} OF ${cards.length}`] : []),
      product.productName,
      ...(card.serial ? [`SERIAL: ${card.serial}`] : []),
      `${String(product.credentialLabel).toUpperCase()}: ${card.pin}`,
      "",
      "How to use this card",
      ...product.steps.map((step, stepIndex) => `${stepIndex + 1}. ${step}`),
      "",
      `Reference: ${reference}`,
      `Date: ${String(date || "").slice(0, 10)}`,
      "",
      `Issued by the relevant examination body. ${MOCK_BRAND_NAME} is a distributor and is not responsible for examinations or results. Keep this card private.`,
    ];
    const content = [
      "BT",
      "/F1 12 Tf",
      "50 760 Td",
      "18 TL",
      ...lines.flatMap((line) => [
        `(${escapeMockPdfText(line)}) Tj T*`,
      ]),
      "ET",
    ].join("\n");
    const pageId = 4 + index * 2;
    const contentId = pageId + 1;
    objects[pageId - 1] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId - 1] =
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return pdf;
};
let mockPinStock = [];
let mockPinStockSequence = 0;

const mockStockServiceName = (serviceId) =>
  getServiceById(serviceId)?.name || serviceId;

const createMockStockItem = (serviceId, overrides = {}) => {
  mockPinStockSequence += 1;
  const sequence = String(mockPinStockSequence).padStart(4, "0");
  const now = new Date().toISOString();
  const service = getServiceById(serviceId);
  const isWaec = MOCK_STOCK_SERIAL_REQUIRED.has(serviceId);
  return {
    id: `mock-stock-${sequence}`,
    serviceId,
    serviceName: service?.name || serviceId,
    pin: isWaec
      ? `WCHK-DEMO-${sequence}`
      : `${serviceId.startsWith("neco-everify") ? "NECO-EV" : "NECO-TK"}-DEMO-${sequence}`,
    serial: isWaec ? `WSER-DEMO-${sequence}` : null,
    status: "available",
    batch: "demo-batch",
    costPrice: Number(service?.priceMock) || 0,
    requestId: null,
    soldAt: null,
    disabledAt: null,
    disabledReason: null,
    replacedAt: null,
    replacedByItemId: null,
    replacementForItemId: null,
    refundedAt: null,
    refundReference: null,
    faultyReason: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
};

const serializeMockStockItem = (item) => {
  if (!item) return null;
  return {
    id: item.id,
    serviceId: item.serviceId,
    serviceName: item.serviceName || mockStockServiceName(item.serviceId),
    status: item.status,
    batch: item.batch ?? null,
    costPrice: item.costPrice ?? null,
    hasSerial: Boolean(item.serial),
    pinMasked: item.pin ? maskDemoIdentifier(item.pin) : null,
    serialMasked: item.serial ? maskDemoIdentifier(item.serial) : null,
    requestId: item.requestId || null,
    soldAt: item.soldAt || null,
    disabledAt: item.disabledAt || null,
    replacedAt: item.replacedAt || null,
    replacedByItemId: item.replacedByItemId || null,
    replacementForItemId: item.replacementForItemId || null,
    refundedAt: item.refundedAt || null,
    refundReference: item.refundReference || null,
    faultyReason: item.faultyReason || null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt || item.createdAt,
  };
};

const seedMockPinStock = () => {
  mockPinStock = [];
  mockPinStockSequence = 0;
  for (const serviceId of STOCK_SERVICE_IDS) {
    for (let index = 0; index < 3; index += 1) {
      mockPinStock.push(createMockStockItem(serviceId));
    }
  }
};

const buildMockPinStockCounts = () => {
  const counts = {};
  for (const serviceId of STOCK_SERVICE_IDS) {
    const items = mockPinStock.filter((item) => item.serviceId === serviceId);
    const available = items.filter((item) => item.status === "available").length;
    counts[serviceId] = {
      available,
      sold: items.filter((item) => item.status === "sold").length,
      disabled: items.filter((item) => item.status === "disabled").length,
      total: items.length,
      lowStockThreshold: MOCK_PIN_STOCK_LOW_THRESHOLD,
      lowStock: available <= MOCK_PIN_STOCK_LOW_THRESHOLD,
    };
  }
  return counts;
};

export const setMockPinStockCount = (serviceId, count) => {
  if (!isStockService(serviceId)) return;
  const numeric = Math.max(0, Math.floor(Number(count) || 0));
  mockPinStock = mockPinStock.filter(
    (item) => !(item.serviceId === serviceId && item.status === "available"),
  );
  for (let index = 0; index < numeric; index += 1) {
    mockPinStock.push(createMockStockItem(serviceId));
  }
};

const parseMockCsvText = (csv) => {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;
  const text = String(csv ?? "").replace(/^\uFEFF/, "");
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (inQuotes) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += character;
      }
    } else if (character === '"') {
      inQuotes = true;
    } else if (character === ",") {
      row.push(cell);
      cell = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell);
      cell = "";
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
    } else {
      cell += character;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  return rows.map((cells) => cells.map((value) => value.trim()));
};

const MOCK_CSV_HEADER_ALIASES = {
  serviceid: "serviceId",
  service: "serviceId",
  pin: "pin",
  token: "pin",
  serial: "serial",
  serialnumber: "serial",
  batch: "batch",
  costprice: "costPrice",
  cost: "costPrice",
};

const analyzeMockPinStockCsv = (payload = {}) => {
  const rows = parseMockCsvText(payload.csv);
  if (rows.length < 1) {
    throw new ApiError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "CSV is empty.",
    });
  }
  const header = rows[0].map((cell) =>
    String(cell).toLowerCase().replace(/[\s_-]/g, ""),
  );
  const dataRows = rows.slice(1);
  if (dataRows.length < 1) {
    throw new ApiError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "CSV has no data rows.",
    });
  }
  const indexes = {};
  header.forEach((name, index) => {
    const key = MOCK_CSV_HEADER_ALIASES[name];
    if (key && indexes[key] === undefined) indexes[key] = index;
  });
  if (indexes.pin === undefined) {
    throw new ApiError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "CSV must include a pin or token column.",
    });
  }

  const cell = (cells, index) =>
    index === undefined ? "" : String(cells[index] ?? "").trim();
  const valid = [];
  const invalid = [];
  const duplicate = [];
  const seen = new Set();
  const defaultServiceId = String(payload.serviceId || "").trim();
  const defaultBatch = String(payload.batch || "").trim();
  const defaultCostPrice = payload.costPrice;

  dataRows.forEach((cells, index) => {
    const row = index + 2;
    const serviceId = cell(cells, indexes.serviceId) || defaultServiceId || null;
    const pin = cell(cells, indexes.pin);
    const serial = cell(cells, indexes.serial);
    const batch = cell(cells, indexes.batch) || defaultBatch || null;
    const rawCost = cell(cells, indexes.costPrice);
    const costPrice = rawCost === "" ? defaultCostPrice : Number(rawCost);
    const pinMasked = pin ? maskDemoIdentifier(pin) : null;
    const serialMasked = serial ? maskDemoIdentifier(serial) : null;

    const fail = (reason) =>
      invalid.push({
        row,
        serviceId: serviceId && isStockService(serviceId) ? serviceId : "unknown",
        pinMasked,
        serialMasked,
        reason,
      });

    if (!serviceId || !isStockService(serviceId)) {
      fail("This service does not use PIN stock fulfilment.");
      return;
    }
    if (!pin) {
      fail("PIN is required.");
      return;
    }
    if (MOCK_STOCK_SERIAL_REQUIRED.has(serviceId) && !serial) {
      fail("Serial is required for this service.");
      return;
    }
    if (
      costPrice !== undefined &&
      costPrice !== null &&
      costPrice !== "" &&
      (!Number.isFinite(Number(costPrice)) || Number(costPrice) < 0)
    ) {
      fail("Cost price must be a valid non-negative number.");
      return;
    }
    const dedupeKey = `${serviceId}:${pin}`;
    if (seen.has(dedupeKey)) {
      duplicate.push({
        row,
        serviceId,
        pinMasked,
        serialMasked,
        reason: "Duplicate row in CSV.",
      });
      return;
    }
    seen.add(dedupeKey);

    if (
      mockPinStock.some(
        (item) => item.serviceId === serviceId && item.pin === pin,
      )
    ) {
      duplicate.push({
        row,
        serviceId,
        pinMasked,
        serialMasked,
        reason: "PIN already exists in stock.",
      });
      return;
    }

    valid.push({
      row,
      serviceId,
      pin,
      serial: serial || null,
      serialMasked,
      batch: batch || null,
      costPrice:
        costPrice === undefined || costPrice === null || costPrice === ""
          ? Number(getServiceById(serviceId)?.priceMock) || 0
          : Number(costPrice),
      pinMasked,
    });
  });

  return { valid, invalid, duplicate };
};

const serializeMockCsvRow = (row) => ({
  row: row.row,
  serviceId: row.serviceId || null,
  pinMasked: row.pinMasked ?? null,
  serialMasked: row.serialMasked ?? null,
  ...(row.batch ? { batch: row.batch } : {}),
  ...(row.costPrice !== undefined ? { costPrice: row.costPrice } : {}),
  ...(row.reason ? { reason: row.reason } : {}),
});

const serializeMockCsvAnalysis = ({ valid, invalid, duplicate }) => {
  const byService = {};
  for (const serviceId of STOCK_SERVICE_IDS) {
    byService[serviceId] = { valid: 0, invalid: 0, duplicate: 0, total: 0 };
  }
  const bucketFor = (serviceId) => {
    const key = serviceId && typeof serviceId === "string" ? serviceId : "unknown";
    if (!byService[key]) {
      byService[key] = { valid: 0, invalid: 0, duplicate: 0, total: 0 };
    }
    return byService[key];
  };
  valid.forEach((row) => {
    const bucket = bucketFor(row.serviceId);
    bucket.valid += 1;
    bucket.total += 1;
  });
  invalid.forEach((row) => {
    const bucket = bucketFor(row.serviceId);
    bucket.invalid += 1;
    bucket.total += 1;
  });
  duplicate.forEach((row) => {
    const bucket = bucketFor(row.serviceId);
    bucket.duplicate += 1;
    bucket.total += 1;
  });
  return {
    valid: valid.map(serializeMockCsvRow),
    invalid: invalid.map(serializeMockCsvRow),
    duplicate: duplicate.map(serializeMockCsvRow),
    summary: {
      total: valid.length + invalid.length + duplicate.length,
      valid: valid.length,
      invalid: invalid.length,
      duplicate: duplicate.length,
      byService,
    },
  };
};

// NIMC services stay locked in mock mode unless a demo explicitly enables the
// exact service ids, mirroring the server's ENABLED_NIMC_SERVICES list.
let mockEnabledNimcServices = [];
const mockBulkSubmissions = new Map();
let mockBulkJobs = [];
let mockBulkSlipFee = 0;
let mockBulkSequence = 0;

const BULK_DEMO_SERVICE_ID = "nimc-nin-personalization";
const BULK_MAX_IDS = 100;
const getMockBulkDefinition = (serviceId) =>
  getBulkServiceDefinition(serviceId) || getServiceById(serviceId)?.bulk || null;

export const setMockEnabledNimcServices = (ids = []) => {
  mockEnabledNimcServices = Array.isArray(ids) ? [...ids] : [];
};

export const setMockBulkSlipFee = (fee) => {
  const numeric = Number(fee);
  mockBulkSlipFee = Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
};

const buildMockServiceAvailability = () => {
  const map = {};
  for (const entry of services) {
    if (!isNimcService(entry)) continue;
    const enabled = mockEnabledNimcServices.includes(entry.id);
    map[entry.id] = {
      enabled,
      disabledReason: enabled ? null : NIMC_DISABLED_REASON,
    };
  }
  return map;
};

const maskDemoIdentifier = (value) => {
  const text = String(value || "");
  if (text.length <= 4) return "*".repeat(text.length);
  const visibleStart = text.length >= 8 ? 2 : 1;
  return `${text.slice(0, visibleStart)}${"*".repeat(
    Math.max(1, text.length - visibleStart - 2),
  )}${text.slice(-2)}`;
};

const maskDemoResult = (serviceId, rawResult) => {
  if (!rawResult) return null;
  const definition = getMockBulkDefinition(serviceId);
  const output = { ...rawResult };
  for (const field of definition?.resultFields || []) {
    if (rawResult[field.key]) {
      output[field.key] = maskDemoIdentifier(rawResult[field.key]);
    }
  }
  return output;
};

const makeBulkJobId = () => {
  mockBulkSequence += 1;
  return `mock-bulk-job-${mockBulkSequence}`;
};

const makeBulkSubmissionId = () => {
  mockBulkSequence += 1;
  return `mock-bulk-sub-${mockBulkSequence}`;
};

const seedMockBulkJobs = () => {
  const now = Date.now();
  const iso = (offsetMs) => new Date(now - offsetMs).toISOString();
  const makeSeedJob = ({
    id,
    reference,
    serviceId,
    input,
    status,
    amount,
    message = null,
    rejectionReason = null,
    refundReference = null,
    rawResult = null,
    hasSlip = false,
    slipAvailable = false,
    createdAt,
    updatedAt,
    claimedAt = null,
    completedAt = null,
    rejectedAt = null,
    retentionRedacted = false,
  }) => {
    const definition = getMockBulkDefinition(serviceId);
    return {
      id,
      inputKey: definition?.inputKey || "trackingId",
      input,
      requestId: id,
      reference,
      serviceId,
      serviceName: getServiceById(serviceId)?.name || serviceId,
      status,
      amount,
      currency: "NGN",
      message,
      rejectionReason,
      refundReference,
      result: maskDemoResult(serviceId, rawResult),
      rawResult,
      hasSlip,
      slipAvailable,
      slipFee: 0,
      slipFeeChargedAt: null,
      createdAt,
      updatedAt,
      claimedAt,
      completedAt,
      rejectedAt,
      retentionRedacted,
    };
  };
  mockBulkJobs = [
    makeSeedJob({
      id: "mock-bulk-job-1",
      reference: "NIMC-BULK-DEMO0001",
      serviceId: "nimc-nin-personalization",
      input: "DEMO123456",
      status: "completed",
      amount: 5000,
      message: "Completed",
      rawResult: {
        name: "Adaeze Okafor",
        nin: "12345678901",
        message: "Official slip ready.",
      },
      hasSlip: true,
      slipAvailable: true,
      createdAt: iso(1000 * 60 * 60 * 30),
      updatedAt: iso(1000 * 60 * 60 * 5),
      claimedAt: iso(1000 * 60 * 60 * 6),
      completedAt: iso(1000 * 60 * 60 * 5),
    }),
    makeSeedJob({
      id: "mock-bulk-job-2",
      reference: "NIMC-BULK-DEMO0002",
      serviceId: "nimc-nin-personalization",
      input: "DEMO789012",
      status: "processing",
      amount: 5000,
      message: "Being processed by staff.",
      createdAt: iso(1000 * 60 * 60 * 3),
      updatedAt: iso(1000 * 60 * 60 * 2),
      claimedAt: iso(1000 * 60 * 60 * 2),
    }),
    makeSeedJob({
      id: "mock-bulk-job-3",
      reference: "NIMC-BULK-DEMO0003",
      serviceId: "nimc-nin-personalization",
      input: "DEMO345678",
      status: "rejected",
      amount: 5000,
      rejectionReason: "NIN record not found at NIMC.",
      refundReference: "REFUND-MOCK-0003",
      createdAt: iso(1000 * 60 * 60 * 8),
      updatedAt: iso(1000 * 60 * 60 * 7),
      claimedAt: iso(1000 * 60 * 60 * 8),
      rejectedAt: iso(1000 * 60 * 60 * 7),
    }),
    makeSeedJob({
      id: "mock-bulk-job-4",
      reference: "NIMC-VAL-DEMO0001",
      serviceId: "nimc-nin-validation",
      input: "12345678901",
      status: "completed",
      amount: 1000,
      rawResult: { dateOfBirth: "1990-05-14", message: "Record validated." },
      hasSlip: true,
      slipAvailable: true,
      createdAt: iso(1000 * 60 * 60 * 20),
      updatedAt: iso(1000 * 60 * 60 * 4),
      claimedAt: iso(1000 * 60 * 60 * 5),
      completedAt: iso(1000 * 60 * 60 * 4),
    }),
    makeSeedJob({
      id: "mock-bulk-job-5",
      reference: "NIMC-VAL-DEMO0002",
      serviceId: "nimc-nin-validation",
      input: "98765432109",
      status: "rejected",
      amount: 1000,
      rejectionReason: "NIN record not found at NIMC.",
      refundReference: "REFUND-MOCK-0005",
      createdAt: iso(1000 * 60 * 60 * 9),
      updatedAt: iso(1000 * 60 * 60 * 8),
      claimedAt: iso(1000 * 60 * 60 * 9),
      rejectedAt: iso(1000 * 60 * 60 * 8),
    }),
    makeSeedJob({
      id: "mock-bulk-job-6",
      reference: "NIMC-IPE-DEMO0001",
      serviceId: "nimc-ipe-clearance",
      input: "IPE1234567890AB",
      status: "completed",
      amount: 3000,
      rawResult: {
        oldTrackingId: "TRK123456789",
        nin: "12345678901",
        message: "Clearance issued.",
      },
      hasSlip: true,
      slipAvailable: true,
      createdAt: iso(1000 * 60 * 60 * 18),
      updatedAt: iso(1000 * 60 * 60 * 3),
      claimedAt: iso(1000 * 60 * 60 * 4),
      completedAt: iso(1000 * 60 * 60 * 3),
    }),
    makeSeedJob({
      id: "mock-bulk-job-7",
      reference: "NIMC-IPE-DEMO0002",
      serviceId: "nimc-ipe-clearance",
      input: "IPE0987654321XY",
      status: "processing",
      amount: 3000,
      message: "Being processed by staff.",
      createdAt: iso(1000 * 60 * 60 * 2),
      updatedAt: iso(1000 * 60 * 60 * 1),
      claimedAt: iso(1000 * 60 * 60 * 1),
    }),
    makeSeedJob({
      id: "mock-bulk-job-8",
      reference: "NIMC-MOD-DEMO0001",
      serviceId: "nimc-mod-validation",
      input: "45678901234",
      status: "completed",
      amount: 1500,
      rawResult: {
        dateOfBirth: "1985-11-02",
        message: "Modification record validated.",
      },
      hasSlip: false,
      slipAvailable: false,
      createdAt: iso(1000 * 60 * 60 * 12),
      updatedAt: iso(1000 * 60 * 60 * 6),
      claimedAt: iso(1000 * 60 * 60 * 7),
      completedAt: iso(1000 * 60 * 60 * 6),
    }),
    makeSeedJob({
      id: "mock-bulk-job-9",
      reference: "NIMC-MOD-DEMO0002",
      serviceId: "nimc-mod-validation",
      input: "56789012345",
      status: "rejected",
      amount: 1500,
      rejectionReason: "Modification record not found at NIMC.",
      refundReference: "REFUND-MOCK-0009",
      createdAt: iso(1000 * 60 * 60 * 10),
      updatedAt: iso(1000 * 60 * 60 * 9),
      claimedAt: iso(1000 * 60 * 60 * 10),
      rejectedAt: iso(1000 * 60 * 60 * 9),
    }),
    // Old completed record simulating the retention redactor's output.
    makeSeedJob({
      id: "mock-bulk-job-10",
      reference: "NIMC-MOD-DEMO0003",
      serviceId: "nimc-mod-validation",
      input: "11122233344",
      status: "completed",
      amount: 1500,
      message: "Retention policy applied.",
      rawResult: {
        dateOfBirth: "1980-01-01",
        message: "Retention policy applied.",
      },
      hasSlip: false,
      slipAvailable: false,
      createdAt: iso(1000 * 60 * 60 * 24 * 30),
      updatedAt: iso(1000 * 60 * 60 * 24 * 29),
      claimedAt: iso(1000 * 60 * 60 * 24 * 30),
      completedAt: iso(1000 * 60 * 60 * 24 * 29),
      retentionRedacted: true,
    }),
  ];
  mockBulkSequence = 10;
};

const MOCK_RETENTION_REDACTION_MESSAGE =
  "Input and result details were redacted by the retention policy and can no longer be revealed.";

const isMockBulkJobRetentionRedacted = (job) =>
  Boolean(job?.retentionRedacted || job?.redactedByRetention);

const mockBulkInputRedacted = (job) =>
  Boolean(job?.inputRedacted) || isMockBulkJobRetentionRedacted(job);

const mockBulkResultRedacted = (job) =>
  Boolean(job?.resultRedacted) || isMockBulkJobRetentionRedacted(job);

const maskMockBulkResult = (serviceId, result) => {
  if (!result) return null;
  const definition = getMockBulkDefinition(serviceId);
  const output = { ...result };
  for (const field of definition?.resultFields || []) {
    const value = output[field.key];
    if (value !== undefined && value !== null && value !== "") {
      output[field.key] = maskDemoIdentifier(value);
    }
  }
  return output;
};

const redactMockBulkResult = (serviceId, result) => {
  if (!result) return null;
  const definition = getMockBulkDefinition(serviceId);
  const output = { ...result };
  for (const field of definition?.resultFields || []) {
    const value = output[field.key];
    if (value !== undefined && value !== null && value !== "") {
      output[field.key] = "[REDACTED]";
    }
  }
  return output;
};

const mockBulkRetentionMessageFor = (job) => {
  const label =
    job.inputKey === "trackingId"
      ? "tracking ID"
      : job.inputKey === "nin"
        ? "NIN"
        : "input";
  return `The ${label} was redacted by the retention policy and can no longer be revealed.`;
};

const findMockBulkJob = (id) => {
  const job = mockBulkJobs.find((entry) => entry.id === id);
  if (!job) {
    throw new ApiError({
      status: 404,
      code: "JOB_NOT_FOUND",
      message: "Bulk job not found.",
    });
  }
  return job;
};

const throwIfMockInputRedacted = (job) => {
  if (mockBulkInputRedacted(job)) {
    throw new ApiError({
      status: 409,
      code: "REDACTED_BY_RETENTION",
      message: mockBulkRetentionMessageFor(job),
    });
  }
};

const assertMockJobFullResultAccess = (job) => {
  if (mockBulkInputRedacted(job) || mockBulkResultRedacted(job)) {
    throw new ApiError({
      status: 409,
      code: "REDACTED_BY_RETENTION",
      message: mockBulkRetentionMessageFor(job),
    });
  }
  if (job.status !== "completed") {
    throw new ApiError({
      status: 409,
      code: "RESULT_NOT_AVAILABLE",
      message: "Only completed jobs have successful results to reveal or copy.",
    });
  }
};

const rawMockBulkResult = (job) => {
  const result = job.rawResult || job.result || {};
  return result && typeof result === "object" ? result : {};
};

const mockFullResultFields = (serviceId) =>
  (getMockBulkDefinition(serviceId)?.resultFields || []).map(
    (field) => field.key,
  );

const mockFullValue = (job, fieldKeys) => {
  const result = rawMockBulkResult(job);
  const fullResult = { ...result };
  for (const key of fieldKeys) {
    if (fullResult[key] !== undefined && fullResult[key] !== null) {
      fullResult[key] = String(fullResult[key]);
    }
  }
  return {
    inputKey: job.inputKey || getMockBulkDefinition(job.serviceId)?.inputKey || "trackingId",
    input: String(job.input ?? ""),
    result: fullResult,
    fieldKeys,
  };
};

const csvEscapeMock = (value) => {
  const text =
    value === undefined || value === null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const buildMockFullCsv = (serviceId, jobs) => {
  const isValidation =
    serviceId === "nimc-nin-validation" || serviceId === "nimc-mod-validation";
  const isIpe = serviceId === "nimc-ipe-clearance";
  const rows = jobs.map((job, index) => {
    const fieldKeys = mockFullResultFields(serviceId);
    const values = mockFullValue(job, fieldKeys);
    const result = values.result || {};
    const message = job.rejectionReason || result.message || job.message || "";
    const date = job.completedAt || job.createdAt || "";
    if (isValidation) {
      return [
        index + 1,
        values.input,
        "Completed",
        result.dateOfBirth || "",
        message,
        date,
      ];
    }
    if (isIpe) {
      return [
        index + 1,
        values.input,
        "Completed",
        result.oldTrackingId || "",
        result.nin || "",
        message,
        date,
      ];
    }
    return [
      job.reference || "",
      job.serviceName || "",
      values.input,
      "Completed",
      Number(job.amount) || 0,
      job.currency || "NGN",
      result.name || "",
      result.nin || "",
      message,
      job.fileReference || job.hasSlip || job.slipAvailable ? "Yes" : "No",
      job.createdAt || "",
      job.updatedAt || "",
    ];
  });
  const headers = isValidation
    ? ["S/N", "NIN", "Status", "DOB", "Message", "Date / time"]
    : isIpe
      ? [
          "S/N",
          "Input",
          "Status",
          "Old tracking ID",
          "NIN",
          "Message",
          "Date / time",
        ]
      : [
          "Reference",
          "Service",
          "Tracking ID",
          "Status",
          "Amount",
          "Currency",
          "Name",
          "NIN",
          "Message",
          "Slip available",
          "Created at",
          "Updated at",
        ];
  return [headers, ...rows]
    .map((row) => row.map(csvEscapeMock).join(","))
    .join("\r\n");
};

const serializeMockBulkJob = (job) => {
  const definition = getMockBulkDefinition(job.serviceId);
  const inputKey = job.inputKey || definition?.inputKey || "trackingId";
  const inputRedacted = mockBulkInputRedacted(job);
  const resultRedacted = mockBulkResultRedacted(job);
  const retentionRedacted = inputRedacted || resultRedacted;
  const masked = inputRedacted ? "[REDACTED]" : maskDemoIdentifier(job.input);
  const result = resultRedacted
    ? redactMockBulkResult(job.serviceId, job.result || job.rawResult)
    : job.result || maskMockBulkResult(job.serviceId, job.rawResult);
  return {
    id: job.id,
    requestId: job.requestId,
    reference: job.reference,
    serviceId: job.serviceId,
    serviceName: job.serviceName,
    isBulkJob: true,
    requestType: "bulk_job",
    status: job.status,
    inputKey,
    inputMasked: masked,
    maskedInput: masked,
    trackingIdMasked: masked,
    maskedTrackingId: masked,
    maskedInputs: { [inputKey]: masked },
    ...(inputKey === "nin" ? { ninMasked: masked } : {}),
    inputRedacted,
    resultRedacted,
    retentionRedacted,
    redactedByRetention: retentionRedacted,
    retention: {
      redacted: retentionRedacted,
      inputRedacted,
      resultRedacted,
      message: retentionRedacted ? MOCK_RETENTION_REDACTION_MESSAGE : null,
    },
    amount: job.amount,
    currency: job.currency,
    message: job.message,
    rejectionReason: job.rejectionReason,
    refundReference: job.refundReference,
    result,
    hasSlip: job.hasSlip,
    slipAvailable: job.slipAvailable,
    slipFee: job.slipFeeChargedAt
      ? Number(job.slipFee) || 0
      : mockBulkSlipFee,
    slipFeeCharged: Boolean(job.slipFeeChargedAt),
    slipFeeChargedAt: job.slipFeeChargedAt,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    claimedAt: job.claimedAt,
    completedAt: job.completedAt,
    rejectedAt: job.rejectedAt,
  };
};

const MOCK_NYSC_FORM = {
  id: "mock-form-nysc",
  slug: "nysc-registration-assistance",
  title: "NYSC Registration Assistance",
  description:
    "Submit your NYSC registration details and supporting documents for review and assistance.",
  instructions:
    "Complete every required field and upload clear supporting documents. The applicant must attend in person for biometric capture. DosaClick staff will contact you with appointment details after reviewing your submission. Fields marked sensitive are encrypted and masked in listings and receipts.",
  turnaroundText:
    "Most applications are reviewed within 24-48 hours. We will contact you to schedule your in-person biometric capture.",
  price: 2500,
  currency: "NGN",
  status: "draft",
  version: 1,
  acceptingSubmissions: false,
  statusMessage: "This form is not yet open for submissions.",
  fields: [
    {
      key: "nin",
      label: "NIN",
      type: "text",
      required: true,
      options: [],
      helpText: "Enter your 11-digit National Identification Number.",
      sensitive: true,
    },
    {
      key: "fullName",
      label: "Full name",
      type: "text",
      required: true,
      options: [],
      helpText: "Enter your full name as it appears on your NYSC documents.",
      sensitive: false,
    },
    {
      key: "dateOfBirth",
      label: "Date of birth",
      type: "date",
      required: true,
      options: [],
      helpText: "",
      sensitive: false,
    },
    {
      key: "jambRegNumber",
      label: "JAMB registration number",
      type: "text",
      required: true,
      options: [],
      helpText: "",
      sensitive: false,
    },
    {
      key: "matricNumber",
      label: "Matriculation number",
      type: "text",
      required: true,
      options: [],
      helpText: "",
      sensitive: false,
    },
    {
      key: "institution",
      label: "Institution",
      type: "text",
      required: true,
      options: [],
      helpText: "",
      sensitive: false,
    },
    {
      key: "course",
      label: "Course of study",
      type: "text",
      required: true,
      options: [],
      helpText: "",
      sensitive: false,
    },
    {
      key: "qualification",
      label: "Qualification",
      type: "text",
      required: true,
      options: [],
      helpText: "For example: B.Sc., HND or ND.",
      sensitive: false,
    },
    {
      key: "graduationDate",
      label: "Graduation date",
      type: "date",
      required: true,
      options: [],
      helpText: "",
      sensitive: false,
    },
    {
      key: "email",
      label: "Email address",
      type: "email",
      required: true,
      options: [],
      helpText: "",
      sensitive: false,
    },
    {
      key: "phone",
      label: "Phone number",
      type: "phone",
      required: true,
      options: [],
      helpText: "Enter a Nigerian phone number, e.g. 08012345678.",
      sensitive: false,
    },
    {
      key: "stateOfOrigin",
      label: "State of origin",
      type: "select",
      required: true,
      options: ["Lagos", "Abuja", "Kano"],
      helpText: "",
      sensitive: false,
    },
    {
      key: "maritalStatus",
      label: "Marital status",
      type: "select",
      required: true,
      options: ["Single", "Married", "Divorced", "Widowed"],
      helpText: "",
      sensitive: false,
    },
    {
      key: "passportPhoto",
      label: "Passport photograph",
      type: "file",
      required: true,
      options: [],
      helpText:
        "Upload a recent passport photograph (PDF, JPG or PNG, max 5 MB).",
      sensitive: false,
    },
    {
      key: "marriageCertificate",
      label: "Marriage certificate",
      type: "file",
      required: false,
      options: [],
      helpText: "Optional. Upload if married (PDF, JPG or PNG, max 5 MB).",
      sensitive: false,
    },
    {
      key: "medicalReport",
      label: "Medical report",
      type: "file",
      required: false,
      options: [],
      helpText:
        "Optional. Upload if applicable (PDF, JPG or PNG, max 5 MB). Treated as sensitive.",
      sensitive: true,
    },
    {
      key: "consent",
      label: "Consent",
      type: "checkbox",
      required: true,
      options: [],
      helpText:
        "I confirm the information provided is accurate and consent to DosaClick processing this application.",
      sensitive: false,
    },
  ],
};

let mockForms = [];
let mockFormSubmissions = [];

export const resetMockState = () => {
  mockWalletBalance = DEMO_WALLET.balance;
  mockTransactions = [...INITIAL_DEMO_TRANSACTIONS];
  mockWalletAccount = null;
  mockHistory = [];
  mockNotifications = INITIAL_DEMO_NOTIFICATIONS.map((item) => ({ ...item }));
  mockIdempotency.clear();
  mockEnabledNimcServices = [];
  mockBulkSubmissions.clear();
  mockBulkSlipFee = 0;
  seedMockPinStock();
  seedMockBulkJobs();
  mockForms = [
    {
      ...MOCK_NYSC_FORM,
      fields: MOCK_NYSC_FORM.fields.map((entry) => ({
        ...entry,
        options: [...entry.options],
      })),
    },
  ];
  mockFormSubmissions = [];
};
resetMockState();

const getMockForm = (slug) => mockForms.find((form) => form.slug === slug);

const mockFormStatusMessage = (status) =>
  status === "draft"
    ? "This form is not yet open for submissions."
    : status === "closed"
      ? "This form is closed for submissions."
      : null;

const serializeMockForm = (form) => ({
  ...form,
  turnaroundText: form.turnaroundText || "",
  acceptingSubmissions: form.status === "open",
  statusMessage: mockFormStatusMessage(form.status),
  fields: (form.fields || []).map((entry) => ({
    ...entry,
    options: [...(entry.options || [])],
  })),
});

const serializeMockAdminForm = (form) => ({
  ...serializeMockForm(form),
  submissionCount: mockFormSubmissions.filter(
    (entry) => entry.formSlug === form.slug,
  ).length,
});

const mockSlugify = (value) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70) || "programme-form";

const mockFieldKey = (label, usedKeys) => {
  const words = String(label || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let base =
    words
      .map((word, index) =>
        index === 0
          ? word.toLowerCase()
          : `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`,
      )
      .join("") || "field";
  if (!/^[A-Za-z]/.test(base)) base = `field${base}`;
  base = base.slice(0, 56);
  let candidate = base;
  let suffix = 2;
  while (usedKeys.has(candidate)) {
    candidate = `${base}${suffix}`;
    suffix += 1;
  }
  return candidate;
};

const mockIsBlockedField = (field) =>
  /\b(password|passcode|passwd|pin|card|cardholder|cvv|cvc)\b/i.test(
    `${field?.label || ""} ${field?.key || ""}`,
  );

const mockIsAlwaysSensitive = (field) =>
  /\b(nin|bvn|national identification number|bank verification number)\b/i.test(
    `${field?.label || ""} ${field?.key || ""}`,
  );

const normalizeMockAdminFields = (rawFields, existingFields = []) => {
  if (!Array.isArray(rawFields)) {
    throw new ApiError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Fields must be a list.",
    });
  }
  const existingByKey = new Map(
    (existingFields || []).map((entry) => [entry.key, entry]),
  );
  const usedKeys = new Set(existingByKey.keys());
  return rawFields.map((entry) => {
    const label = String(entry?.label || "").trim();
    if (!label) {
      throw new ApiError({
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Each field requires a label.",
      });
    }
    const candidateKey =
      typeof entry.key === "string" && existingByKey.has(entry.key)
        ? entry.key
        : "";
    if (mockIsBlockedField({ label, key: candidateKey })) {
      throw new ApiError({
        status: 400,
        code: "BLOCKED_FIELD",
        message:
          "Password, PIN, and card fields are not allowed on programme forms.",
      });
    }
    const key = candidateKey || mockFieldKey(label, usedKeys);
    usedKeys.add(key);
    const type = String(entry.type || "text");
    const options =
      type === "select"
        ? (Array.isArray(entry.options) ? entry.options : [])
            .map((option) =>
              typeof option === "string"
                ? option.trim()
                : String(option?.value ?? option?.label ?? "").trim(),
            )
            .filter(Boolean)
        : [];
    if (type === "select" && options.length === 0) {
      throw new ApiError({
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Select fields require at least one option.",
      });
    }
    return {
      key,
      label,
      type,
      required: Boolean(entry.required),
      options,
      helpText: String(entry.helpText || "").trim(),
      sensitive:
        Boolean(entry.sensitive) ||
        mockIsAlwaysSensitive({ label, key }),
    };
  });
};

const isMockFile = (value) =>
  value &&
  typeof value === "object" &&
  typeof value.name === "string" &&
  (typeof value.size === "number" || typeof value.type === "string");

const parseFormPayload = (body) => {
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    let inputs = {};
    const raw = body.get("inputs");
    if (raw !== null && raw !== undefined) {
      try {
        const parsed = JSON.parse(String(raw));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          inputs = parsed;
        }
      } catch {
        inputs = {};
      }
    }
    const files = {};
    body.forEach((value, key) => {
      if (key !== "inputs" && isMockFile(value)) files[key] = value;
    });
    return { inputs, files };
  }
  const payload = parseRequestBody(body);
  const inputs =
    payload.inputs && typeof payload.inputs === "object" && !Array.isArray(payload.inputs)
      ? payload.inputs
      : {};
  return { inputs, files: {} };
};

const validateMockFormSubmission = (form, inputs, files) => {
  const errors = {};
  const fieldByKey = new Map(form.fields.map((entry) => [entry.key, entry]));

  Object.keys(inputs).forEach((key) => {
    const field = fieldByKey.get(key);
    if (!field) {
      errors[key] = "Unknown field is not allowed.";
    } else if (field.type === "file") {
      errors[key] = `${field.label} must be uploaded as a file.`;
    }
  });

  form.fields.forEach((field) => {
    if (errors[field.key]) return;
    if (field.type === "file") {
      const file = files[field.key];
      if (!file) {
        if (field.required) errors[field.key] = `${field.label} is required.`;
        return;
      }
      const extension = String(file.name || "").toLowerCase().split(".").pop();
      if (!["pdf", "jpg", "jpeg", "png"].includes(extension)) {
        errors[field.key] = `${field.label}: Only PDF, JPG, and PNG files are allowed.`;
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        errors[field.key] = `${field.label}: Files must be 5 MB or smaller.`;
      }
      return;
    }

    const value = inputs[field.key];
    if (field.type === "checkbox") {
      const checked = value === true || value === "true" || value === "on";
      if (field.required && !checked) {
        errors[field.key] = `${field.label} must be checked.`;
      }
      return;
    }

    const text = value === undefined || value === null ? "" : String(value).trim();
    if (!text) {
      if (field.required) errors[field.key] = `${field.label} is required.`;
      return;
    }
    if (field.key === "nin" && !/^\d{11}$/.test(text)) {
      errors[field.key] = "Enter a valid 11-digit NIN.";
    } else if (
      field.type === "email" &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text)
    ) {
      errors[field.key] = "Enter a valid email address.";
    } else if (
      field.type === "phone" &&
      !/^(?:\+234|0)[789][01]\d{8}$/.test(text)
    ) {
      errors[field.key] =
        "Enter a valid Nigerian phone number (e.g. 08012345678).";
    } else if (field.type === "select") {
      if (!field.options.some((option) => String(option) === text)) {
        errors[field.key] = `Select a valid option for ${field.label}.`;
      }
    }
  });

  return errors;
};

const parseRequestBody = (body) => {
  if (!body) return {};
  if (typeof body === "string") {
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof body === "object") return body;
  return {};
};

const withQuery = (endpoint) => String(endpoint).split("?")[0];

export async function mockRequest(endpoint, options = {}) {
  const path = withQuery(endpoint);
  const method = (options.method || "GET").toUpperCase();

  if (path === "/auth/login" && method === "POST") {
    return {
      success: true,
      user: { ...DEMO_USER },
      tokenType: "Bearer",
      accessToken: DEMO_TOKEN,
      expiresIn: "15m",
    };
  }

  if (path === "/auth/register" && method === "POST") {
    return {
      success: true,
      user: { ...DEMO_USER },
      tokenType: "Bearer",
      accessToken: DEMO_TOKEN,
      expiresIn: "15m",
    };
  }

  if (path === "/auth/verify-email" && method === "POST") {
    return { success: true, message: "Email verified." };
  }

  if (path === "/auth/resend-verification" && method === "POST") {
    return { success: true, message: "Verification email sent." };
  }

  if (path === "/auth/refresh" && method === "POST") {
    return {
      success: true,
      user: { ...DEMO_USER },
      tokenType: "Bearer",
      accessToken: DEMO_TOKEN,
      expiresIn: "15m",
    };
  }

  if (path === "/auth/logout" && method === "POST") {
    return { success: true };
  }

  if (path === "/auth/me" && method === "GET") {
    return { success: true, user: { ...DEMO_USER } };
  }

  if (path === "/wallet/account" && method === "POST") {
    mockWalletAccount = {
      accountReference: "MOCK-RESERVED-ACCOUNT",
      status: "ACTIVE",
      accounts: [
        {
          accountNumber: "0000000000",
          bankName: "Demo Bank",
        },
      ],
      createdAt: new Date().toISOString(),
    };
    return {
      success: true,
      account: { ...mockWalletAccount },
      fundingFeeNaira: 0,
    };
  }

  if (path === "/wallet/sync" && method === "POST") {
    return {
      success: true,
      checked: 0,
      credited: 0,
      alreadyCredited: 0,
      ignored: 0,
      flagged: 0,
      wallet: {
        balance: mockWalletBalance,
        currency: "NGN",
        updatedAt: DEMO_WALLET.updatedAt,
      },
    };
  }

  if (path === "/notifications" && method === "GET") {
    const query = new URLSearchParams(String(endpoint).split("?")[1] || "");
    const page = Math.max(1, Number.parseInt(query.get("page"), 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(query.get("limit"), 10) || 10),
    );
    const sorted = [...mockNotifications].sort(
      (left, right) =>
        new Date(right.createdAt).getTime() -
        new Date(left.createdAt).getTime(),
    );
    return {
      success: true,
      notifications: sorted.slice((page - 1) * limit, page * limit),
      unreadCount: mockNotifications.filter((item) => !item.readAt).length,
      pagination: {
        page,
        limit,
        total: sorted.length,
        totalPages: Math.ceil(sorted.length / limit),
      },
    };
  }

  if (path === "/notifications/read-all" && method === "POST") {
    const readAt = new Date().toISOString();
    const modifiedCount = mockNotifications.filter((item) => !item.readAt).length;
    mockNotifications = mockNotifications.map((item) =>
      item.readAt ? item : { ...item, readAt },
    );
    return { success: true, modifiedCount };
  }

  const notificationReadMatch = path.match(/^\/notifications\/([^/]+)\/read$/);
  if (notificationReadMatch && method === "POST") {
    const notification = mockNotifications.find(
      (item) => item.id === notificationReadMatch[1],
    );
    if (!notification) {
      throw new ApiError({
        status: 404,
        code: "NOTIFICATION_NOT_FOUND",
        message: "Notification not found.",
      });
    }
    if (!notification.readAt) notification.readAt = new Date().toISOString();
    return { success: true, notification: { ...notification } };
  }

  if (path === "/auth/forgot-password") {
    return {
      success: true,
      message: "Mock mode: no email was sent.",
    };
  }

  if (path === "/admin/forms" && method === "GET") {
    return {
      success: true,
      forms: mockForms.map(serializeMockAdminForm),
    };
  }

  if (path === "/admin/forms" && method === "POST") {
    const payload = parseRequestBody(options.body);
    const title = String(payload.title || "").trim();
    if (!title) {
      throw new ApiError({
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Title is required.",
      });
    }
    const price = Number(payload.price) || 0;
    if (price < 0) {
      throw new ApiError({
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Price must be zero or more.",
      });
    }
    const fields = normalizeMockAdminFields(payload.fields || [], []);
    const baseSlug = mockSlugify(title);
    let slug = baseSlug;
    let suffix = 2;
    while (mockForms.some((form) => form.slug === slug)) {
      slug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    const now = new Date().toISOString();
    const form = {
      id: `mock-form-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      slug,
      title,
      description: String(payload.description || "").trim(),
      instructions: String(payload.instructions || "").trim(),
      turnaroundText: String(payload.turnaroundText || "").trim(),
      price,
      currency: "NGN",
      status: "draft",
      version: 1,
      fields,
      createdAt: now,
      updatedAt: now,
    };
    mockForms = [...mockForms, form];
    return { success: true, form: serializeMockAdminForm(form) };
  }

  const adminFormActionMatch = path.match(
    /^\/admin\/forms\/([^/]+)\/(duplicate|open|close)$/,
  );
  if (adminFormActionMatch && method === "POST") {
    const form = mockForms.find(
      (entry) => entry.id === decodeURIComponent(adminFormActionMatch[1]),
    );
    if (!form) {
      throw new ApiError({
        status: 404,
        code: "FORM_NOT_FOUND",
        message: "Form not found.",
      });
    }
    const action = adminFormActionMatch[2];
    if (action === "duplicate") {
      const baseSlug = `${form.slug}-copy`;
      let slug = baseSlug;
      let suffix = 2;
      while (mockForms.some((entry) => entry.slug === slug)) {
        slug = `${baseSlug}-${suffix}`;
        suffix += 1;
      }
      const now = new Date().toISOString();
      const copy = {
        ...serializeMockForm(form),
        id: `mock-form-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        slug,
        title: `${form.title} (Copy)`,
        status: "draft",
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      mockForms = [...mockForms, copy];
      return { success: true, form: serializeMockAdminForm(copy) };
    }
    if (action === "open" && (!form.fields || form.fields.length === 0)) {
      throw new ApiError({
        status: 400,
        code: "FORM_FIELDS_REQUIRED",
        message: "Add at least one field before opening this form.",
      });
    }
    form.status = action === "open" ? "open" : "closed";
    form.updatedAt = new Date().toISOString();
    return { success: true, form: serializeMockAdminForm(form) };
  }

  const adminFormMatch = path.match(/^\/admin\/forms\/([^/]+)$/);
  if (adminFormMatch) {
    const id = decodeURIComponent(adminFormMatch[1]);
    const form = mockForms.find((entry) => entry.id === id);
    if (!form) {
      throw new ApiError({
        status: 404,
        code: "FORM_NOT_FOUND",
        message: "Form not found.",
      });
    }
    if (method === "GET") {
      return { success: true, form: serializeMockAdminForm(form) };
    }
    if (method === "PATCH") {
      const payload = parseRequestBody(options.body);
      if (payload.title !== undefined) {
        const title = String(payload.title || "").trim();
        if (!title) {
          throw new ApiError({
            status: 400,
            code: "VALIDATION_ERROR",
            message: "Title is required.",
          });
        }
        form.title = title;
      }
      if (payload.description !== undefined) {
        form.description = String(payload.description || "").trim();
      }
      if (payload.instructions !== undefined) {
        form.instructions = String(payload.instructions || "").trim();
      }
      if (payload.turnaroundText !== undefined) {
        form.turnaroundText = String(payload.turnaroundText || "").trim();
      }
      if (payload.price !== undefined) {
        const price = Number(payload.price) || 0;
        if (price < 0) {
          throw new ApiError({
            status: 400,
            code: "VALIDATION_ERROR",
            message: "Price must be zero or more.",
          });
        }
        form.price = price;
      }
      if (payload.fields !== undefined) {
        form.fields = normalizeMockAdminFields(payload.fields, form.fields);
      }
      if (form.status !== "draft") {
        form.version = (Number(form.version) || 1) + 1;
      }
      form.updatedAt = new Date().toISOString();
      return { success: true, form: serializeMockAdminForm(form) };
    }
    if (method === "DELETE") {
      const submissionCount = mockFormSubmissions.filter(
        (entry) => entry.formSlug === form.slug,
      ).length;
      if (submissionCount > 0) {
        throw new ApiError({
          status: 409,
          code: "FORM_HAS_SUBMISSIONS",
          message:
            "Forms with submissions cannot be deleted. Close the form instead.",
        });
      }
      mockForms = mockForms.filter((entry) => entry.id !== id);
      return { success: true, id, slug: form.slug, deleted: true };
    }
  }

  if (path === "/forms" && method === "GET") {
    return {
      success: true,
      forms: mockForms.map(serializeMockForm),
    };
  }

  const formSubmissionsMatch = path.match(/^\/forms\/([^/]+)\/submissions$/);
  if (formSubmissionsMatch && method === "GET") {
    const slug = decodeURIComponent(formSubmissionsMatch[1]);
    return {
      success: true,
      submissions: mockFormSubmissions
        .filter((entry) => entry.formSlug === slug)
        .map((entry) => ({ ...entry, maskedInputs: { ...entry.maskedInputs } })),
    };
  }

  if (formSubmissionsMatch && method === "POST") {
    const slug = decodeURIComponent(formSubmissionsMatch[1]);
    const form = getMockForm(slug);
    if (!form) {
      throw new ApiError({
        status: 404,
        code: "FORM_NOT_FOUND",
        message: "Form not found.",
      });
    }
    if (form.status !== "open") {
      throw new ApiError({
        status: 403,
        code: "FORM_NOT_OPEN",
        message:
          form.statusMessage ||
          (form.status === "draft"
            ? "This form is not yet open for submissions."
            : "This form is closed for submissions."),
      });
    }

    const idempotencyKey =
      options.idempotencyKey ||
      options.headers?.["Idempotency-Key"] ||
      options.headers?.["idempotency-key"];
    if (!idempotencyKey) {
      throw new ApiError({
        status: 400,
        code: "IDEMPOTENCY_KEY_REQUIRED",
        message: "Idempotency-Key header is required for form submissions.",
      });
    }
    if (mockIdempotency.has(idempotencyKey)) {
      return {
        ...mockIdempotency.get(idempotencyKey),
        idempotentReplay: true,
      };
    }

    const { inputs, files } = parseFormPayload(options.body);
    const fieldErrors = validateMockFormSubmission(form, inputs, files);
    if (Object.keys(fieldErrors).length > 0) {
      throw new ApiError({
        status: 422,
        code: "VALIDATION_ERROR",
        message: "Please check the submitted details.",
        details: { fields: fieldErrors },
      });
    }

    const amount = Number(form.price) || 0;
    if (amount > mockWalletBalance) {
      throw new ApiError({
        status: 402,
        code: "INSUFFICIENT_BALANCE",
        message: "Insufficient wallet balance.",
      });
    }
    mockWalletBalance -= amount;
    const balance = mockWalletBalance;

    const nonFileSchema = form.fields
      .filter((entry) => entry.type !== "file")
      .map((entry) => ({ ...entry, name: entry.key }));
    const maskedInputs = maskFields(nonFileSchema, inputs);
    const uploads = [];
    form.fields
      .filter((entry) => entry.type === "file")
      .forEach((entry) => {
        const file = files[entry.key];
        if (!file) return;
        const uploadId = `mock-upload-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        maskedInputs[entry.key] = entry.sensitive
          ? "[REDACTED]"
          : "[file uploaded]";
        uploads.push({
          id: uploadId,
          fieldKey: entry.key,
          mimeType: file.type || "application/octet-stream",
          size: file.size || 0,
          sensitive: Boolean(entry.sensitive),
          deleted: false,
          createdAt: new Date().toISOString(),
          downloadUrl: `/api/forms/uploads/${uploadId}`,
        });
      });

    const requestId = `mock-form-req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const reference = `FORM-${requestId.replace(/^mock-form-req-/, "MOCK-").toUpperCase()}`;
    const now = new Date().toISOString();
    const response = {
      success: true,
      requestId,
      serviceId: `form:${form.slug}`,
      serviceName: form.title,
      formSlug: form.slug,
      formVersion: form.version,
      form: {
        slug: form.slug,
        version: form.version,
        title: form.title,
      },
      status: "pending",
      amount,
      currency: "NGN",
      balance,
      reference,
      providerReference: null,
      maskedInputs,
      uploads,
      result: null,
      message: "Request submitted and awaiting staff/admin fulfilment.",
    };
    mockFormSubmissions = [
      {
        id: requestId,
        reference,
        formSlug: form.slug,
        formVersion: form.version,
        status: "pending",
        maskedInputs,
        message: response.message,
        refundReference: null,
        price: amount,
        currency: "NGN",
        uploads,
        createdAt: now,
        updatedAt: now,
      },
      ...mockFormSubmissions,
    ];
    mockIdempotency.set(idempotencyKey, response);
    return response;
  }

  const formMatch = path.match(/^\/forms\/([^/]+)$/);
  if (formMatch && method === "GET") {
    const form = getMockForm(decodeURIComponent(formMatch[1]));
    if (!form) {
      throw new ApiError({
        status: 404,
        code: "FORM_NOT_FOUND",
        message: "Form not found.",
      });
    }
    return {
      success: true,
      form: serializeMockForm(form),
    };
  }

  if (path === "/services" && method === "GET") {
    const availability = buildMockServiceAvailability();
    return {
      success: true,
      services: services.map((entry) => {
        const nimc = isNimcService(entry);
        const enabled = isServiceAvailable(entry, availability);
        return {
          id: entry.id,
          name: entry.name,
          category: entry.category,
          subgroup: entry.subgroup || null,
          description: entry.description,
          price: entry.priceMock,
          currency: "NGN",
          enabled,
          nimc,
          available: enabled,
          disabledReason: nimc && !enabled ? NIMC_DISABLED_REASON : null,
          fulfilment: entry.fulfilment || null,
          requiredRoles: Array.isArray(entry.requiredRole)
            ? entry.requiredRole
            : ["user", "staff", "admin"],
          requestable: !entry.placeholder && !entry.page,
          ...(entry.bulk
            ? {
                bulk: {
                  ...entry.bulk,
                  slipFee: mockBulkSlipFee,
                },
              }
            : {}),
        };
      }),
    };
  }

  if (path === "/services/history" && method === "GET") {
    return {
      success: true,
      entries: mockHistory.map(({ result, ...item }) => ({
        ...item,
        quantity:
          item.quantity ||
          (Array.isArray(result?.pins) ? result.pins.length : 1),
        hasResult: Boolean(result || item.fileReference),
      })),
    };
  }

  const requestPinMatch = path.match(/^\/requests\/([^/]+)\/pin$/);
  if (requestPinMatch && method === "GET") {
    const identifier = decodeURIComponent(requestPinMatch[1]);
    const entry = mockHistory.find(
      (item) => item.id === identifier || item.reference === identifier,
    );
    const pins = Array.isArray(entry?.result?.pins)
      ? entry.result.pins
          .filter((item) => !item?.refunded)
          .filter((item) => typeof item?.pin === "string" && item.pin)
          .map((item) => ({
            pin: item.pin,
            ...(typeof item.serial === "string" && item.serial
              ? { serial: item.serial }
              : {}),
          }))
      : null;
    if (
      !entry ||
      entry.status !== "completed" ||
      entry.result?.type !== "pin" ||
      ((!pins || pins.length === 0) &&
        (typeof entry.result?.pin !== "string" || !entry.result.pin))
    ) {
      throw new ApiError({
        status: 404,
        code: "PIN_RESULT_NOT_FOUND",
        message: "PIN result not found.",
      });
    }
    if (pins && pins.length > 0) {
      return { success: true, pins };
    }
    const payload = { success: true, pin: entry.result.pin };
    if (typeof entry.result.serial === "string" && entry.result.serial) {
      payload.serial = entry.result.serial;
    }
    return payload;
  }

  const requestPinCardMatch = path.match(/^\/requests\/([^/]+)\/pin-card$/);
  if (requestPinCardMatch && method === "GET") {
    const identifier = decodeURIComponent(requestPinCardMatch[1]);
    const entry = mockHistory.find(
      (item) => item.id === identifier || item.reference === identifier,
    );
    if (!entry) {
      throw new ApiError({
        status: 404,
        code: "REQUEST_NOT_FOUND",
        message: "Service request not found.",
      });
    }
    if (entry.status === "refunded" || entry.refundedAt) {
      throw new ApiError({
        status: 409,
        code: "PIN_CARD_REFUNDED",
        message:
          "This request was refunded, so a PIN card is no longer available.",
      });
    }
    if (entry.status !== "completed") {
      throw new ApiError({
        status: 409,
        code: "PIN_CARD_NOT_COMPLETED",
        message:
          "A PIN card is only available after the request is completed.",
      });
    }
    const product = MOCK_PIN_CARD_PRODUCTS[entry.serviceId];
    const resultPins = Array.isArray(entry.result?.pins)
      ? entry.result.pins
      : null;
    const singlePin = typeof entry.result?.pin === "string" && entry.result.pin;
    if (
      !product ||
      entry.result?.type !== "pin" ||
      ((!resultPins || resultPins.length === 0) && !singlePin)
    ) {
      throw new ApiError({
        status: 404,
        code: "PIN_CARD_NOT_AVAILABLE",
        message: "A PIN card is not available for this request.",
      });
    }
    const hasRedacted = resultPins
      ? resultPins.some(
          (item) =>
            item?.pin?.redacted ||
            item?.serial?.redacted ||
            item?.pin === "[REDACTED]" ||
            item?.serial === "[REDACTED]",
        )
      : entry.result?.redacted ||
        entry.result?.pin === "[REDACTED]" ||
        entry.result?.serial === "[REDACTED]" ||
        entry.result?.pin?.redacted ||
        entry.result?.serial?.redacted;
    if (hasRedacted) {
      throw new ApiError({
        status: 410,
        code: "PIN_CARD_REDACTED",
        message:
          "PIN details were redacted by the retention policy and can no longer be included on a card.",
      });
    }
    const activePins = resultPins
      ? resultPins.filter((item) => item && !item.refunded)
      : null;
    if (resultPins && activePins.length === 0) {
      throw new ApiError({
        status: 410,
        code: "PIN_CARD_EXPIRED",
        message: "PIN details are no longer available for this card.",
      });
    }
    const pdf = buildMockPinCardPdf({
      product,
      ...(activePins
        ? { pins: activePins }
        : {
            pin: entry.result.pin,
            serial:
              typeof entry.result.serial === "string" && entry.result.serial
                ? entry.result.serial
                : null,
          }),
      reference: entry.reference || entry.id,
      date: entry.completedAt || entry.createdAt || new Date().toISOString(),
    });
    return new Blob([pdf], { type: "application/pdf" });
  }

  const serviceRequestsMatch = path.match(/^\/services\/([^/]+)\/requests$/);
  if (serviceRequestsMatch && method === "GET") {
    const serviceId = decodeURIComponent(serviceRequestsMatch[1]);
    const query = new URLSearchParams(String(endpoint).split("?")[1] || "");
    const page = Math.max(1, Number.parseInt(query.get("page"), 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(query.get("limit"), 10) || 20),
    );
    const status = query.get("status");
    const search = (query.get("search") || "").trim().toLowerCase();
    const matchingRequests = mockHistory
      .filter((entry) => {
        if (entry.serviceId !== serviceId) return false;
        if (status === "failed") {
          if (!["rejected", "refunded"].includes(entry.status)) return false;
        } else if (status && entry.status !== status) {
          return false;
        }
        return (
          !search ||
          [entry.reference, entry.refundReference]
            .filter(Boolean)
            .some((reference) => reference.toLowerCase().includes(search))
        );
      })
      .sort(
        (left, right) =>
          new Date(right.createdAt).getTime() -
          new Date(left.createdAt).getTime(),
      );
    const total = matchingRequests.length;
    const start = (page - 1) * limit;

    return {
      success: true,
      requests: matchingRequests.slice(start, start + limit).map((entry) => ({
        reference: entry.reference || null,
        serviceName: entry.serviceName,
        status: entry.status,
        maskedInputs: entry.maskedInputs || {},
        message: entry.message || null,
        refundReference: entry.refundReference || null,
        price: entry.amount,
        quantity:
          entry.quantity ||
          (Array.isArray(entry.result?.pins)
            ? entry.result.pins.length
            : 1),
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt || entry.createdAt,
        hasResult: Boolean(entry.result || entry.fileReference),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  if (path.startsWith("/services/") && method === "POST") {
    const serviceId = path.slice("/services/".length);
    const service = getServiceById(serviceId);
    if (!service) {
      throw new ApiError({
        status: 404,
        code: "SERVICE_NOT_FOUND",
        message: "Service not found.",
      });
    }

    if (
      isNimcService(service) &&
      !isServiceAvailable(service, buildMockServiceAvailability())
    ) {
      throw new ApiError({
        status: 403,
        code: "NIMC_LICENCE_REQUIRED",
        message: "Requires NIMC licence. NIMC Services are disabled.",
      });
    }

    if (!service.enabled) {
      throw new ApiError({
        status: 403,
        code: "SERVICE_DISABLED",
        message: "This service is currently disabled.",
      });
    }

    const idempotencyKey =
      options.idempotencyKey ||
      options.headers?.["Idempotency-Key"] ||
      options.headers?.["idempotency-key"];

    if (!idempotencyKey) {
      throw new ApiError({
        status: 400,
        code: "IDEMPOTENCY_KEY_REQUIRED",
        message: "Idempotency-Key header is required for service requests.",
      });
    }

    if (mockIdempotency.has(idempotencyKey)) {
      return {
        ...mockIdempotency.get(idempotencyKey),
        idempotentReplay: true,
      };
    }

    const payload = parseRequestBody(options.body);
    const inputs = payload.inputs || {};
    const validationErrors = validateServiceInputs(service.inputs, inputs);
    if (hasValidationErrors(validationErrors)) {
      throw new ApiError({
        status: 422,
        code: "VALIDATION_ERROR",
        message: "Please check the submitted details.",
        details: { fields: validationErrors },
      });
    }

    const stockService = isStockService(service.id);
    const quantity = stockService
      ? parsePinPurchaseQuantity(payload.quantity)
      : 1;
    if (!quantity) {
      throw new ApiError({
        status: 422,
        code: "VALIDATION_ERROR",
        message: "Please check the submitted details.",
        details: {
          fields: {
            quantity: `Quantity must be a whole number between 1 and ${MAX_PIN_PURCHASE_QUANTITY}.`,
          },
        },
      });
    }

    const unitPrice = Number(service.priceMock) || 0;
    const amount = unitPrice * quantity;
    let reservedStockItems = [];
    if (stockService) {
      reservedStockItems = mockPinStock
        .filter(
          (item) => item.serviceId === service.id && item.status === "available",
        )
        .slice(0, quantity);
      if (reservedStockItems.length < quantity) {
        throw new ApiError({
          status: 409,
          code: "OUT_OF_STOCK",
          message:
            quantity > 1
              ? "Not enough PINs are available: this PIN is currently out of stock in the requested quantity. No charge was made."
              : "This PIN is currently out of stock. No charge was made.",
        });
      }
    }

    if (amount > mockWalletBalance) {
      throw new ApiError({
        status: 402,
        code: "INSUFFICIENT_BALANCE",
        message: "Insufficient wallet balance.",
      });
    }

    const balanceBefore = mockWalletBalance;
    mockWalletBalance -= amount;
    const balanceAfter = mockWalletBalance;
    const maskedInputs = maskFields(service.inputs, inputs);
    const now = new Date().toISOString();
    const requestId = `mock-req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const reference = `SRV-${requestId.replace(/^mock-req-/, "MOCK-").toUpperCase()}`;
    const manual = !stockService && service.fulfilment === "manual";
    let providerResult = null;
    let stockResult = null;

    if (stockService) {
      reservedStockItems.forEach((item) => {
        item.status = "sold";
        item.requestId = requestId;
        item.soldAt = now;
        item.updatedAt = now;
      });
      const entries = reservedStockItems.map((item) => ({
        pin: item.pin,
        ...(item.serial ? { serial: item.serial } : {}),
      }));
      stockResult =
        entries.length === 1
          ? {
              type: "pin",
              title: "PIN ready",
              ...entries[0],
            }
          : {
              type: "pin",
              title: "PIN ready",
              quantity: entries.length,
              pins: entries,
            };
    } else if (!manual) {
      providerResult = await executeProviderOperation(
        service.providerKey,
        inputs,
        { mockMode: true },
      );
    }

    const result = stockService ? stockResult : providerResult;
    const status = stockService
      ? "completed"
      : manual
        ? "pending"
        : "completed";
    const message = stockService
      ? "PIN ready"
      : manual
        ? "Request submitted and awaiting staff/admin fulfilment."
        : providerResult?.message || "Request completed.";

    const response = {
      success: true,
      requestId,
      serviceId: service.id,
      serviceName: service.name,
      status,
      amount,
      ...(quantity > 1 ? { quantity } : {}),
      currency: "NGN",
      balance: balanceAfter,
      reference,
      providerReference: providerResult?.reference || null,
      maskedInputs,
      result,
      message,
    };

    mockHistory = [
      {
        id: requestId,
        serviceId: service.id,
        serviceName: service.name,
        category: service.category,
        amount,
        unitPrice,
        quantity,
        currency: "NGN",
        status: response.status,
        reference: response.reference,
        providerReference: response.providerReference,
        refundReference: null,
        maskedInputs,
        mock: true,
        createdAt: now,
        updatedAt: now,
        completedAt: status === "completed" ? now : null,
        refundedAt: null,
        message: response.message,
        result,
        ...(stockService
          ? { stockItemIds: reservedStockItems.map((item) => item.id) }
          : {}),
      },
      ...mockHistory,
    ];

    mockTransactions = [
      {
        id: `mock-tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: "debit",
        reason: "service_purchase",
        amount,
        currency: "NGN",
        balanceBefore,
        balanceAfter,
        status: "completed",
        reference: `MOCK-DEBIT-${requestId}`,
        serviceRequestId: requestId,
        createdAt: now,
      },
      ...mockTransactions,
    ];

    mockIdempotency.set(idempotencyKey, response);
    return response;
  }

  const bulkStatusMatches = (job, status) => {
    if (!status) return true;
    if (status === "failed") {
      return job.status === "rejected" || job.status === "refunded";
    }
    if (status === "processing") {
      return job.status === "pending" || job.status === "processing";
    }
    return job.status === status;
  };

  const listMockBulkJobs = (rawEndpoint, { includeOwner = false } = {}) => {
    const query = new URLSearchParams(String(rawEndpoint).split("?")[1] || "");
    const serviceId =
      query.get("serviceId") || query.get("service") || BULK_DEMO_SERVICE_ID;
    const status = query.get("status") || "";
    const search = (query.get("search") || "").trim();
    const page = Math.max(1, Number.parseInt(query.get("page"), 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(query.get("limit"), 10) || 10),
    );
    const sortField = query.get("sort") || "createdAt";
    const order = query.get("order") === "asc" ? 1 : -1;
    const forService = mockBulkJobs.filter((job) => job.serviceId === serviceId);
    const countBy = (predicate) => forService.filter(predicate).length;
    const completed = countBy((job) => job.status === "completed");
    const failed = countBy(
      (job) => job.status === "rejected" || job.status === "refunded",
    );
    const pending = countBy((job) => job.status === "pending");
    const inProgress = countBy((job) => job.status === "processing");
    const lastValidationAt =
      forService
        .filter((job) => job.status === "completed")
        .map((job) => job.completedAt || job.updatedAt)
        .filter(Boolean)
        .sort()
        .pop() || null;
    const stats = {
      total: forService.length,
      pending,
      inProgress,
      processing: pending + inProgress,
      completed,
      successful: completed,
      failed,
      successRate:
        forService.length > 0
          ? Math.round((completed / forService.length) * 1000) / 10
          : 0,
      lastValidationAt,
      lastCompletedAt: lastValidationAt,
    };
    const filtered = forService.filter((job) => {
      if (!bulkStatusMatches(job, status)) return false;
      if (!search) return true;
      return (
        job.input === search ||
        String(job.reference || "").toLowerCase().includes(search.toLowerCase())
      );
    });
    const sorted = [...filtered].sort((left, right) => {
      const a = left[sortField];
      const b = right[sortField];
      if (typeof a === "number" && typeof b === "number") {
        return (a - b) * order;
      }
      return String(a ?? "").localeCompare(String(b ?? "")) * order;
    });
    const total = filtered.length;
    const items = sorted
      .slice((page - 1) * limit, page * limit)
      .map((job) => ({
        ...serializeMockBulkJob(job),
        ...(includeOwner
          ? {
              userId: DEMO_USER.id,
              userName: DEMO_USER.name,
              userEmail: DEMO_USER.email,
              claimedBy: null,
              claimedByName: null,
            }
          : {}),
      }));
    return {
      success: true,
      jobs: items,
      stats,
      slipFee: mockBulkSlipFee,
      pagination: {
        page,
        limit,
        total,
        totalPages: total ? Math.ceil(total / limit) : 0,
      },
    };
  };

  // Bulk jobs for NIN Personalization, NIN Validation, Mod Validation, and
  // IPE Clearance (demo/mock mode).
  if (path === "/bulk-jobs" && method === "GET") {
    return listMockBulkJobs(endpoint);
  }

  if (path === "/bulk-jobs" && method === "POST") {
    const payload = parseRequestBody(options.body);
    const serviceId = payload.serviceId || BULK_DEMO_SERVICE_ID;
    const service = getServiceById(serviceId);
    const definition = getMockBulkDefinition(serviceId);
    if (
      !service ||
      !definition ||
      !isServiceAvailable(service, buildMockServiceAvailability())
    ) {
      throw new ApiError({
        status: 403,
        code: "NIMC_LICENCE_REQUIRED",
        message: "Requires NIMC licence. This service is locked on the server.",
      });
    }
    const idempotencyKey =
      options.idempotencyKey ||
      options.headers?.["Idempotency-Key"] ||
      options.headers?.["idempotency-key"];
    if (!idempotencyKey) {
      throw new ApiError({
        status: 400,
        code: "IDEMPOTENCY_KEY_REQUIRED",
        message: "Idempotency-Key header is required for bulk submissions.",
      });
    }
    if (mockBulkSubmissions.has(idempotencyKey)) {
      return { ...mockBulkSubmissions.get(idempotencyKey), idempotentReplay: true };
    }
    const rawInputs =
      payload.trackingIds ??
      payload.trackingIdsText ??
      payload.inputs ??
      payload.inputsText ??
      payload.ids ??
      payload.nins ??
      "";
    const rawIds = Array.isArray(rawInputs)
      ? rawInputs
      : String(rawInputs).split(/[\s,;]+/);
    const tokens = rawIds.map((value) => String(value ?? "").trim()).filter(Boolean);
    const uniqueIds = Array.from(new Set(tokens));
    const maxIds = Math.max(1, Number(definition.maxIdsPerSubmission) || BULK_MAX_IDS);
    const pattern = new RegExp(definition.trackingIdPattern);
    const invalidIds = uniqueIds.filter((id) => !pattern.test(id));
    const ui = definition.ui || {};
    if (uniqueIds.length === 0 || invalidIds.length > 0 || uniqueIds.length > maxIds) {
      throw new ApiError({
        status: 422,
        code: "VALIDATION_ERROR",
        message:
          uniqueIds.length > maxIds
            ? `Submit at most ${maxIds} ${ui.plural || "inputs"} at once.`
            : `Enter valid ${ui.plural || "inputs"} (${ui.formatRule || "valid format"}).`,
        details: {
          fields: { trackingIds: `Invalid ${ui.plural || "inputs"}.` },
          invalidCount: invalidIds.length,
        },
      });
    }
    const unitPrice = Number(service.priceMock) || 0;
    const total = unitPrice * uniqueIds.length;
    if (total > mockWalletBalance) {
      throw new ApiError({
        status: 402,
        code: "INSUFFICIENT_BALANCE",
        message: "Insufficient wallet balance. No request was submitted and nothing was deducted.",
      });
    }
    const submissionId = makeBulkSubmissionId();
    const now = new Date().toISOString();
    const balanceBefore = mockWalletBalance;
    mockWalletBalance -= total;
    const inputKey = definition.inputKey || "trackingId";
    const created = uniqueIds.map((input, index) => {
      const job = {
        id: makeBulkJobId(),
        inputKey,
        input,
        requestId: makeBulkJobId(),
        reference: `NIMC-BULK-${submissionId.replace(/\D/g, "").slice(-4)}${index + 1}`,
        serviceId: service.id,
        serviceName: service.name,
        status: "pending",
        amount: unitPrice,
        currency: "NGN",
        message: null,
        rejectionReason: null,
        refundReference: null,
        result: null,
        rawResult: null,
        hasSlip: false,
        slipAvailable: false,
        slipFee: mockBulkSlipFee,
        slipFeeChargedAt: null,
        createdAt: now,
        updatedAt: now,
        claimedAt: null,
        completedAt: null,
        rejectedAt: null,
      };
      mockBulkJobs.unshift(job);
      return job;
    });
    mockTransactions = [
      {
        id: `mock-tx-${Date.now()}-bulk`,
        type: "debit",
        reason: "service_purchase",
        title: `${service.name} (${uniqueIds.length} ${ui.shortUnits || "IDs"})`,
        amount: total,
        currency: "NGN",
        balanceBefore,
        balanceAfter: mockWalletBalance,
        status: "completed",
        reference: `MOCK-BULK-DEBIT-${submissionId}`,
        createdAt: now,
      },
      ...mockTransactions,
    ];
    const response = {
      success: true,
      submissionId,
      serviceId: service.id,
      serviceName: service.name,
      count: uniqueIds.length,
      unitPrice,
      total,
      currency: "NGN",
      balance: mockWalletBalance,
      jobs: created.map(serializeMockBulkJob),
      idempotentReplay: false,
    };
    mockBulkSubmissions.set(idempotencyKey, response);
    return response;
  }

  const bulkFullRevealMatch = path.match(
    /^\/bulk-jobs\/([^/]+)\/reveal(?:-result)?$/,
  );
  if (bulkFullRevealMatch && method === "POST") {
    const job = findMockBulkJob(bulkFullRevealMatch[1]);
    assertMockJobFullResultAccess(job);
    const fieldKeys = mockFullResultFields(job.serviceId);
    const values = mockFullValue(job, fieldKeys);
    return {
      success: true,
      jobId: job.id,
      inputKey: values.inputKey,
      input: values.input,
      result: values.result,
      fields: fieldKeys,
    };
  }

  const bulkFullCopyJobMatch = path.match(
    /^\/bulk-jobs\/([^/]+)\/copy-successful-full$/,
  );
  if (bulkFullCopyJobMatch && method === "POST") {
    const job = findMockBulkJob(bulkFullCopyJobMatch[1]);
    assertMockJobFullResultAccess(job);
    const fieldKeys = mockFullResultFields(job.serviceId);
    const values = mockFullValue(job, fieldKeys);
    const line = [values.input, ...fieldKeys.map((key) => values.result?.[key] ?? "")]
      .map((value) => String(value ?? ""))
      .join("\t");
    return {
      success: true,
      jobId: job.id,
      count: 1,
      inputKey: values.inputKey,
      input: values.input,
      result: values.result,
      ...Object.fromEntries(fieldKeys.map((key) => [key, values.result?.[key] ?? ""])),
      text: line,
    };
  }

  if (path === "/bulk-jobs/copy-successful-full" && method === "POST") {
    const payload = parseRequestBody(options.body);
    const serviceId = payload.serviceId || BULK_DEMO_SERVICE_ID;
    const service = getServiceById(serviceId);
    const definition = getMockBulkDefinition(serviceId);
    if (
      !service ||
      !definition ||
      !isServiceAvailable(service, buildMockServiceAvailability())
    ) {
      throw new ApiError({
        status: 403,
        code: "NIMC_LICENCE_REQUIRED",
        message: "Requires NIMC licence. This service is locked on the server.",
      });
    }
    const completed = mockBulkJobs
      .filter((job) => job.serviceId === serviceId && job.status === "completed")
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    for (const job of completed) {
      assertMockJobFullResultAccess(job);
    }
    const fieldKeys = mockFullResultFields(serviceId);
    const text = completed
      .map((job) => {
        const values = mockFullValue(job, fieldKeys);
        return [values.input, ...fieldKeys.map((key) => values.result?.[key] ?? "")]
          .map((value) => String(value ?? ""))
          .join("\t");
      })
      .join("\n");
    return { success: true, serviceId, count: completed.length, text };
  }

  if (
    path === "/bulk-jobs/export-successful-full" &&
    (method === "POST" || method === "GET")
  ) {
    const payload = parseRequestBody(options.body);
    const query = new URLSearchParams(String(endpoint).split("?")[1] || "");
    const serviceId =
      payload.serviceId || query.get("serviceId") || BULK_DEMO_SERVICE_ID;
    const service = getServiceById(serviceId);
    const definition = getMockBulkDefinition(serviceId);
    if (
      !service ||
      !definition ||
      !isServiceAvailable(service, buildMockServiceAvailability())
    ) {
      throw new ApiError({
        status: 403,
        code: "NIMC_LICENCE_REQUIRED",
        message: "Requires NIMC licence. This service is locked on the server.",
      });
    }
    const completed = mockBulkJobs
      .filter((job) => job.serviceId === serviceId && job.status === "completed")
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    for (const job of completed) {
      assertMockJobFullResultAccess(job);
    }
    return {
      success: true,
      serviceId,
      count: completed.length,
      csv: buildMockFullCsv(serviceId, completed),
      filename: `${serviceId}-successful-full-${new Date()
        .toISOString()
        .slice(0, 10)}.csv`,
    };
  }

  if (path === "/bulk-jobs/copy-successful" && method === "POST") {
    const payload = parseRequestBody(options.body);
    const serviceId = payload.serviceId || BULK_DEMO_SERVICE_ID;
    const service = getServiceById(serviceId);
    const definition = getMockBulkDefinition(serviceId);
    if (
      !service ||
      !definition ||
      !isServiceAvailable(service, buildMockServiceAvailability())
    ) {
      throw new ApiError({
        status: 403,
        code: "NIMC_LICENCE_REQUIRED",
        message: "Requires NIMC licence. This service is locked on the server.",
      });
    }
    if (!definition.copySuccessful) {
      throw new ApiError({
        status: 400,
        code: "COPY_SUCCESSFUL_NOT_SUPPORTED",
        message: "Copy successful is not available for this service.",
      });
    }
    const completed = mockBulkJobs
      .filter((job) => job.serviceId === serviceId && job.status === "completed")
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    const text = completed
      .map((job) => {
        const maskedResult = job.result || maskDemoResult(serviceId, job.rawResult) || {};
        return [
          maskDemoIdentifier(job.input),
          maskedResult.oldTrackingId || "",
          maskedResult.nin || "",
        ].join("\t");
      })
      .join("\n");
    return { success: true, count: completed.length, text };
  }

  if (path === "/bulk-jobs/check-status" && method === "POST") {
    const payload = parseRequestBody(options.body);
    const trackingId = String(payload.trackingId || payload.input || "").trim();
    const serviceId = payload.serviceId || BULK_DEMO_SERVICE_ID;
    const job = mockBulkJobs.find(
      (entry) => entry.serviceId === serviceId && entry.input === trackingId,
    );
    if (!trackingId || !job) {
      const definition = getMockBulkDefinition(serviceId);
      throw new ApiError({
        status: 404,
        code: "JOB_NOT_FOUND",
        message: `No job was found for that ${definition?.ui?.singular || "tracking ID"}.`,
      });
    }
    return { success: true, job: serializeMockBulkJob(job) };
  }

  if (path === "/bulk-jobs/check-status" && method === "GET") {
    const query = new URLSearchParams(String(endpoint).split("?")[1] || "");
    const trackingId = String(
      query.get("trackingId") || query.get("input") || "",
    ).trim();
    const serviceId = query.get("serviceId") || BULK_DEMO_SERVICE_ID;
    const job = mockBulkJobs.find(
      (entry) => entry.serviceId === serviceId && entry.input === trackingId,
    );
    if (!trackingId || !job) {
      throw new ApiError({
        status: 404,
        code: "JOB_NOT_FOUND",
        message: "No job was found for that tracking ID.",
      });
    }
    return { success: true, job: serializeMockBulkJob(job) };
  }

  const bulkSlipMatch = path.match(/^\/bulk-jobs\/([^/]+)\/slip-access$/);
  if (bulkSlipMatch && method === "POST") {
    const job = mockBulkJobs.find((entry) => entry.id === bulkSlipMatch[1]);
    if (!job) {
      throw new ApiError({
        status: 404,
        code: "JOB_NOT_FOUND",
        message: "Bulk job not found.",
      });
    }
    if (job.status !== "completed" || !job.slipAvailable) {
      throw new ApiError({
        status: 409,
        code: "SLIP_NOT_AVAILABLE",
        message: "A slip is not available for this job.",
      });
    }
    const fee = mockBulkSlipFee;
    const alreadyCharged = Boolean(job.slipFeeChargedAt);
    let feeChargedNow = false;
    if (!alreadyCharged) {
      if (fee > mockWalletBalance) {
        throw new ApiError({
          status: 402,
          code: "INSUFFICIENT_BALANCE",
          message: "Insufficient wallet balance to pay the slip fee.",
        });
      }
      mockWalletBalance -= fee;
      job.slipFee = fee;
      job.slipFeeChargedAt = new Date().toISOString();
      feeChargedNow = fee > 0;
    }
    return {
      success: true,
      downloadUrl: `/api/bulk-jobs/${job.id}/slip-file?mock=1`,
      fee: job.slipFeeChargedAt ? Number(job.slipFee) || 0 : fee,
      feeChargedNow,
      alreadyCharged,
      balance: mockWalletBalance,
      job: serializeMockBulkJob(job),
    };
  }

  if (path === "/admin/bulk-jobs" && method === "GET") {
    return listMockBulkJobs(endpoint, { includeOwner: true });
  }

  if (path === "/admin/bulk-jobs/slip-fee" && method === "POST") {
    const payload = parseRequestBody(options.body);
    const fee = Number(payload.fee ?? payload.slipFee);
    if (!Number.isFinite(fee) || fee < 0) {
      throw new ApiError({
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Enter a valid slip fee (0 or more).",
      });
    }
    mockBulkSlipFee = Math.round(fee * 100) / 100;
    return {
      success: true,
      serviceId: payload.serviceId || BULK_DEMO_SERVICE_ID,
      slipFee: mockBulkSlipFee,
    };
  }

  const bulkCopyMatch = path.match(
    /^\/admin\/bulk-jobs\/([^/]+)\/copy-tracking-id$/,
  );
  if (bulkCopyMatch && method === "POST") {
    const job = mockBulkJobs.find((entry) => entry.id === bulkCopyMatch[1]);
    if (!job) {
      throw new ApiError({
        status: 404,
        code: "JOB_NOT_FOUND",
        message: "Bulk job not found.",
      });
    }
    const definition = getMockBulkDefinition(job.serviceId);
    const inputKey = job.inputKey || definition?.inputKey || "trackingId";
    const input = definition?.copySuccessful
      ? maskDemoIdentifier(job.input)
      : job.input;
    return {
      success: true,
      inputKey,
      input,
      ...(inputKey === "trackingId" ? { trackingId: input } : {}),
      job: serializeMockBulkJob(job),
    };
  }

  const bulkInputAccessMatch = path.match(
    /^\/admin\/bulk-jobs\/([^/]+)\/(reveal-input|copy-input)$/,
  );
  if (
    bulkInputAccessMatch &&
    (method === "POST" || method === "GET")
  ) {
    const job = findMockBulkJob(bulkInputAccessMatch[1]);
    throwIfMockInputRedacted(job);
    const definition = getMockBulkDefinition(job.serviceId);
    const inputKey = job.inputKey || definition?.inputKey || "trackingId";
    const input = String(job.input ?? "");
    const inputs = { [inputKey]: input };
    if (bulkInputAccessMatch[2] === "copy-input") {
      return {
        success: true,
        inputKey,
        input,
        inputs,
        ...(inputKey === "trackingId" ? { trackingId: input } : {}),
      };
    }
    return {
      success: true,
      inputKey,
      input,
      inputs,
      job: serializeMockBulkJob(job),
    };
  }

  const bulkCopyResultMatch = path.match(
    /^\/admin\/bulk-jobs\/([^/]+)\/copy-result$/,
  );
  if (bulkCopyResultMatch && method === "POST") {
    const job = mockBulkJobs.find((entry) => entry.id === bulkCopyResultMatch[1]);
    if (!job) {
      throw new ApiError({
        status: 404,
        code: "JOB_NOT_FOUND",
        message: "Bulk job not found.",
      });
    }
    const definition = getMockBulkDefinition(job.serviceId);
    if (!definition?.copySuccessful) {
      throw new ApiError({
        status: 400,
        code: "COPY_SUCCESSFUL_NOT_SUPPORTED",
        message: "Copy successful is not available for this service.",
      });
    }
    if (job.status !== "completed") {
      throw new ApiError({
        status: 409,
        code: "RESULT_NOT_AVAILABLE",
        message: "Only completed jobs have successful results to copy.",
      });
    }
    const maskedInput = maskDemoIdentifier(job.input);
    const maskedResult = job.result || maskDemoResult(job.serviceId, job.rawResult) || {};
    const oldTrackingId = maskedResult.oldTrackingId || "";
    const nin = maskedResult.nin || "";
    return {
      success: true,
      input: maskedInput,
      oldTrackingId,
      nin,
      text: [maskedInput, oldTrackingId, nin].join("\t"),
    };
  }

  if (path === "/admin/pin-stock/counts" && method === "GET") {
    return {
      success: true,
      counts: buildMockPinStockCounts(),
      lowStockThreshold: MOCK_PIN_STOCK_LOW_THRESHOLD,
    };
  }

  if (path === "/admin/pin-stock" && method === "GET") {
    const query = new URLSearchParams(String(endpoint).split("?")[1] || "");
    const serviceId = query.get("serviceId") || "";
    const status = query.get("status") || "";
    const batch = query.get("batch") || "";
    const page = Math.max(1, Number.parseInt(query.get("page"), 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(query.get("limit"), 10) || 50),
    );
    const filtered = mockPinStock.filter((item) => {
      if (serviceId && item.serviceId !== serviceId) return false;
      if (status && item.status !== status) return false;
      if (batch && item.batch !== batch) return false;
      return true;
    });
    const total = filtered.length;
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);
    return {
      success: true,
      items: items.map(serializeMockStockItem),
      counts: buildMockPinStockCounts(),
      lowStockThreshold: MOCK_PIN_STOCK_LOW_THRESHOLD,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  if (path === "/admin/pin-stock/csv/preview" && method === "POST") {
    const payload = parseRequestBody(options.body);
    return {
      success: true,
      ...serializeMockCsvAnalysis(analyzeMockPinStockCsv(payload)),
    };
  }

  if (path === "/admin/pin-stock/csv/import" && method === "POST") {
    const payload = parseRequestBody(options.body);
    const analysis = analyzeMockPinStockCsv(payload);
    for (const row of analysis.valid) {
      mockPinStock.unshift(
        createMockStockItem(row.serviceId, {
          pin: row.pin,
          serial: row.serial,
          batch: row.batch || "import",
          costPrice: row.costPrice,
        }),
      );
    }
    return {
      success: true,
      insertedCount: analysis.valid.length,
      ...serializeMockCsvAnalysis(analysis),
    };
  }

  if (path === "/admin/pin-stock" && method === "POST") {
    const payload = parseRequestBody(options.body);
    const serviceId = String(payload.serviceId || payload.service || "").trim();
    if (!isStockService(serviceId)) {
      throw new ApiError({
        status: 400,
        code: "PIN_STOCK_NOT_SUPPORTED",
        message: "This service does not use PIN stock fulfilment.",
      });
    }
    const pin = String(payload.pin ?? payload.token ?? "").trim();
    const serial = String(payload.serial ?? "").trim();
    if (!pin) {
      throw new ApiError({
        status: 400,
        code: "VALIDATION_ERROR",
        message: "PIN is required.",
      });
    }
    if (MOCK_STOCK_SERIAL_REQUIRED.has(serviceId) && !serial) {
      throw new ApiError({
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Serial is required for this service.",
      });
    }
    if (
      mockPinStock.some(
        (item) => item.serviceId === serviceId && item.pin === pin,
      )
    ) {
      throw new ApiError({
        status: 409,
        code: "PIN_ALREADY_EXISTS",
        message: "This PIN already exists in stock.",
      });
    }
    const costPrice =
      payload.costPrice !== undefined && payload.costPrice !== ""
        ? Number(payload.costPrice)
        : Number(getServiceById(serviceId)?.priceMock) || 0;
    const item = createMockStockItem(serviceId, {
      pin,
      serial: serial || null,
      batch: String(payload.batch ?? "").trim() || "manual",
      costPrice: Number.isFinite(costPrice) ? costPrice : 0,
    });
    mockPinStock.unshift(item);
    return { success: true, item: serializeMockStockItem(item) };
  }

  const disableStockMatch = path.match(
    /^\/admin\/pin-stock\/([^/]+)\/disable$/,
  );
  if (disableStockMatch && method === "POST") {
    const item = mockPinStock.find(
      (entry) => entry.id === decodeURIComponent(disableStockMatch[1]),
    );
    if (!item) {
      throw new ApiError({
        status: 404,
        code: "PIN_STOCK_ITEM_NOT_FOUND",
        message: "PIN stock item not found.",
      });
    }
    if (item.status !== "available") {
      throw new ApiError({
        status: 409,
        code: "PIN_STOCK_NOT_AVAILABLE",
        message: "Only unsold PINs can be disabled.",
      });
    }
    const now = new Date().toISOString();
    item.status = "disabled";
    item.disabledAt = now;
    item.updatedAt = now;
    return { success: true, item: serializeMockStockItem(item) };
  }

  const replaceStockMatch = path.match(
    /^\/admin\/pin-stock\/([^/]+)\/replace$/,
  );
  if (replaceStockMatch && method === "POST") {
    const payload = parseRequestBody(options.body);
    const reason = String(payload.reason ?? "").trim();
    if (!reason) {
      throw new ApiError({
        status: 400,
        code: "VALIDATION_ERROR",
        message: "A reason is required.",
      });
    }
    const item = mockPinStock.find(
      (entry) => entry.id === decodeURIComponent(replaceStockMatch[1]),
    );
    if (!item) {
      throw new ApiError({
        status: 404,
        code: "PIN_STOCK_ITEM_NOT_FOUND",
        message: "PIN stock item not found.",
      });
    }
    if (item.status !== "sold") {
      throw new ApiError({
        status: 409,
        code: "PIN_NOT_SOLD",
        message: "Only a sold PIN can be replaced or refunded.",
      });
    }
    if (item.replacedAt) {
      throw new ApiError({
        status: 409,
        code: "PIN_ALREADY_REPLACED",
        message: "This faulty PIN has already been replaced.",
      });
    }
    if (item.refundedAt) {
      throw new ApiError({
        status: 409,
        code: "PIN_ALREADY_REFUNDED",
        message: "A refunded PIN cannot be replaced.",
      });
    }
    const replacement = mockPinStock.find(
      (entry) =>
        entry.serviceId === item.serviceId &&
        entry.status === "available" &&
        entry.id !== item.id,
    );
    if (!replacement) {
      throw new ApiError({
        status: 409,
        code: "OUT_OF_STOCK",
        message: "No replacement PIN is available in stock for this service.",
      });
    }
    const now = new Date().toISOString();
    item.replacedAt = now;
    item.replacedByItemId = replacement.id;
    item.faultyReason = reason;
    item.updatedAt = now;
    replacement.status = "sold";
    replacement.requestId = item.requestId;
    replacement.soldAt = now;
    replacement.updatedAt = now;
    const replacementEntry = {
      pin: replacement.pin,
      ...(replacement.serial ? { serial: replacement.serial } : {}),
    };
    mockHistory = mockHistory.map((entry) => {
      if (entry.id !== item.requestId) return entry;
      let nextResult;
      if (Array.isArray(entry.result?.pins)) {
        const itemIds = Array.isArray(entry.stockItemIds)
          ? entry.stockItemIds
          : [];
        const itemIndex = itemIds.indexOf(item.id);
        const pins =
          itemIndex >= 0
            ? entry.result.pins.map((pinEntry, index) =>
                index === itemIndex ? replacementEntry : pinEntry,
              )
            : entry.result.pins.map((pinEntry) =>
                pinEntry.pin === item.pin ? replacementEntry : pinEntry,
              );
        nextResult = { ...entry.result, pins };
      } else {
        nextResult = {
          type: "pin",
          title: "PIN ready",
          ...replacementEntry,
        };
      }
      const stockItemIds = Array.isArray(entry.stockItemIds)
        ? entry.stockItemIds.map((id) =>
            id === item.id ? replacement.id : id,
          )
        : entry.stockItemIds;
      return {
        ...entry,
        ...(stockItemIds ? { stockItemIds } : {}),
        status: "completed",
        message: "PIN ready",
        result: nextResult,
        pinReplacedAt: now,
        updatedAt: now,
      };
    });
    return {
      success: true,
      item: serializeMockStockItem(item),
      replacement: serializeMockStockItem(replacement),
      requestId: item.requestId,
    };
  }

  const refundStockMatch = path.match(/^\/admin\/pin-stock\/([^/]+)\/refund$/);
  if (refundStockMatch && method === "POST") {
    const payload = parseRequestBody(options.body);
    const reason = String(payload.reason ?? "").trim();
    if (!reason) {
      throw new ApiError({
        status: 400,
        code: "VALIDATION_ERROR",
        message: "A reason is required.",
      });
    }
    const item = mockPinStock.find(
      (entry) => entry.id === decodeURIComponent(refundStockMatch[1]),
    );
    if (!item) {
      throw new ApiError({
        status: 404,
        code: "PIN_STOCK_ITEM_NOT_FOUND",
        message: "PIN stock item not found.",
      });
    }
    if (item.status !== "sold") {
      throw new ApiError({
        status: 409,
        code: "PIN_NOT_SOLD",
        message: "Only a sold PIN can be replaced or refunded.",
      });
    }
    if (item.replacedAt) {
      throw new ApiError({
        status: 409,
        code: "PIN_ALREADY_REPLACED",
        message: "A replaced PIN cannot be refunded.",
      });
    }
    if (item.refundedAt) {
      return {
        success: true,
        requestId: item.requestId,
        refundReference: item.refundReference,
        balanceAfter:
          item.refundBalanceAfter !== undefined
            ? item.refundBalanceAfter
            : mockWalletBalance,
        item: serializeMockStockItem(item),
        idempotentReplay: true,
      };
    }
    const requestEntry = mockHistory.find(
      (entry) => entry.id === item.requestId,
    );
    if (!requestEntry || requestEntry.status !== "completed") {
      throw new ApiError({
        status: 409,
        code: "PIN_REQUEST_NOT_COMPLETED",
        message: "Only a completed PIN request can be refunded.",
      });
    }
    const now = new Date().toISOString();
    const resultPins = Array.isArray(requestEntry.result?.pins)
      ? requestEntry.result.pins
      : null;
    const isMultiPin = Boolean(resultPins && resultPins.length > 1);
    const refundReference = `REFUND-MOCK-${String(
      requestEntry.id || item.id,
    ).toUpperCase()}${isMultiPin ? `-${String(item.id).toUpperCase()}` : ""}`;
    const parsedUnitPrice = Number(requestEntry.unitPrice);
    const refundAmount =
      Number.isFinite(parsedUnitPrice) && parsedUnitPrice > 0
        ? parsedUnitPrice
        : (Number(requestEntry.amount) || 0) /
          (isMultiPin ? resultPins.length : 1);
    const itemIds = Array.isArray(requestEntry.stockItemIds)
      ? requestEntry.stockItemIds
      : [];
    const targetItemIndex = itemIds.indexOf(item.id);
    const updatedPins = isMultiPin
      ? resultPins.map((entry, index) => {
          const matches =
            targetItemIndex >= 0
              ? index === targetItemIndex
              : entry?.pin === item.pin;
          return matches
            ? {
                ...entry,
                refunded: true,
                refundedAt: now,
                refundReference,
              }
            : entry;
        })
      : null;
    const allItemsRefunded = Boolean(
      updatedPins && updatedPins.every((entry) => entry?.refunded),
    );
    const balanceBefore = mockWalletBalance;
    mockWalletBalance += refundAmount;
    item.refundedAt = now;
    item.refundReference = refundReference;
    item.refundBalanceAfter = mockWalletBalance;
    item.faultyReason = reason;
    item.updatedAt = now;
    if (isMultiPin) {
      requestEntry.result = { ...requestEntry.result, pins: updatedPins };
      requestEntry.refundReference = refundReference;
      requestEntry.refundedAmount =
        (Number(requestEntry.refundedAmount) || 0) + refundAmount;
      if (allItemsRefunded) {
        requestEntry.status = "refunded";
        requestEntry.refundedAt = now;
      }
    } else {
      requestEntry.status = "refunded";
      requestEntry.refundReference = refundReference;
      requestEntry.refundedAt = now;
    }
    requestEntry.updatedAt = now;
    mockTransactions = [
      {
        id: `mock-tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: "credit",
        reason: "refund",
        title: `Refund — ${requestEntry.serviceName || item.serviceName}`,
        amount: refundAmount,
        currency: "NGN",
        balanceBefore,
        balanceAfter: mockWalletBalance,
        status: "completed",
        reference: refundReference,
        serviceRequestId: item.requestId,
        createdAt: now,
      },
      ...mockTransactions,
    ];
    return {
      success: true,
      requestId: item.requestId,
      refundReference,
      balanceAfter: mockWalletBalance,
      item: serializeMockStockItem(item),
      idempotentReplay: false,
    };
  }

  if (path === "/wallet") {
    return {
      success: true,
      wallet: {
        balance: mockWalletBalance,
        currency: "NGN",
        updatedAt: DEMO_WALLET.updatedAt,
      },
      balance: mockWalletBalance,
      currency: "NGN",
      updatedAt: DEMO_WALLET.updatedAt,
    };
  }
  if (path === "/wallet/account") {
    return {
      success: true,
      account: mockWalletAccount ? { ...mockWalletAccount } : null,
      fundingFeeNaira: 0,
    };
  }
  if (path === "/wallet/transactions") {
    return {
      success: true,
      transactions: mockTransactions.map((item) => ({ ...item })),
    };
  }
  if (method !== "GET") {
    return {
      success: true,
      message: "Mock mode: changes are not saved to a backend.",
    };
  }
  return {};
}
