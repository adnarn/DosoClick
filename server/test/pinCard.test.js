import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ObjectId } from "mongodb";

import { encryptValue } from "../src/utils/encryption.js";
import { buildPinCardDisclaimer } from "../src/utils/pinCard.js";
import {
  buildApp,
  createAndLogin,
  createTestContext,
} from "./helpers.js";

const parsePdf = (response, callback) => {
  const chunks = [];
  response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
  response.on("end", () => callback(null, Buffer.concat(chunks)));
};

const extractPdfText = (buffer) => {
  const raw = buffer.toString("latin1");
  const lines = [];
  for (const match of raw.matchAll(/\[(.*?)\]\s*TJ/gs)) {
    const chunks = [...match[1].matchAll(/<([0-9a-fA-F]+)>/g)].map((entry) =>
      Buffer.from(entry[1], "hex").toString("latin1"),
    );
    lines.push(chunks.join(""));
  }
  return lines.join("\n");
};

const normalizeWhitespace = (value) =>
  String(value || "").replace(/\s+/g, " ").trim();

const encryptField = (value, config) => ({
  encrypted: true,
  masked: "[MASKED]",
  ...encryptValue(value, config.fieldEncryptionKey),
});

const insertRequest = async (
  ctx,
  {
    userId,
    serviceId,
    status = "completed",
    pin = "CARD-PIN-SENTINEL",
    serial = null,
    redacted = false,
    refunded = false,
    reference = `SRV-CARD-${new ObjectId().toHexString().toUpperCase()}`,
    createdAt = new Date("2026-03-01T10:00:00.000Z"),
  },
) => {
  const _id = new ObjectId();
  const doc = {
    _id,
    userId,
    serviceId,
    serviceName: serviceId,
    resultType: "pin",
    reference,
    idempotencyKey: `card-${_id.toHexString()}`,
    status,
    amount: 3000,
    currency: "NGN",
    createdAt,
    updatedAt: createdAt,
    ...(refunded
      ? {
          refundedAt: new Date("2026-03-02T10:00:00.000Z"),
          refundReference: "REFUND-CARD-001",
        }
      : {}),
    ...(status === "completed" || status === "refunded"
      ? {
          completedAt: createdAt,
          result: {
            type: "pin",
            title: "PIN ready",
            pin: redacted
              ? {
                  encrypted: true,
                  redacted: true,
                  masked: "[REDACTED]",
                }
              : encryptField(pin, ctx.config),
            ...(serial
              ? {
                  serial: redacted
                    ? {
                        encrypted: true,
                        redacted: true,
                        masked: "[REDACTED]",
                      }
                    : encryptField(serial, ctx.config),
                }
              : {}),
          },
        }
      : {}),
  };
  await ctx.db.collection("service_requests").insertOne(doc);
  return doc;
};

const insertMultiPinRequest = async (
  ctx,
  {
    userId,
    serviceId,
    pins,
    status = "completed",
    reference = `SRV-MULTI-CARD-${new ObjectId().toHexString().toUpperCase()}`,
    createdAt = new Date("2026-03-02T10:00:00.000Z"),
  },
) => {
  const _id = new ObjectId();
  const doc = {
    _id,
    userId,
    serviceId,
    serviceName: serviceId,
    resultType: "pin",
    reference,
    idempotencyKey: `multi-card-${_id.toHexString()}`,
    status,
    amount: 7000,
    currency: "NGN",
    createdAt,
    updatedAt: createdAt,
    completedAt: createdAt,
    result: {
      type: "pin",
      title: "PIN ready",
      quantity: pins.length,
      pins: pins.map((entry) => ({
        ...(entry.stockItemId ? { stockItemId: entry.stockItemId } : {}),
        pin: entry.redacted
          ? {
              encrypted: true,
              redacted: true,
              masked: "[REDACTED]",
            }
          : encryptField(entry.pin, ctx.config),
        ...(entry.serial
          ? {
              serial: entry.redacted
                ? {
                    encrypted: true,
                    redacted: true,
                    masked: "[REDACTED]",
                  }
                : encryptField(entry.serial, ctx.config),
            }
          : {}),
        ...(entry.refunded ? { refunded: true } : {}),
      })),
    },
  };
  await ctx.db.collection("service_requests").insertOne(doc);
  return doc;
};

describe("PIN card endpoint", () => {
  let ctx;

  beforeAll(async () => {
    ctx = await createTestContext();
  }, 120000);

  afterAll(async () => {
    await ctx.cleanup();
  }, 60000);

  it("generates one-page PDF cards for all four stock PIN services with product copy and disclaimer", async () => {
    const owner = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
    });
    const cases = [
      {
        serviceId: "waec-checker-pin",
        productName: "WAEC Result Checker PIN",
        pin: "WCHK-CARD-PIN-001",
        serial: "WSER-CARD-SERIAL-001",
        credentialLabel: "PIN",
      },
      {
        serviceId: "waec-verification-pin",
        productName: "WAEC Verification PIN",
        pin: "WVFY-CARD-PIN-002",
        serial: "WSER-CARD-SERIAL-002",
        credentialLabel: "PIN",
      },
      {
        serviceId: "neco-token",
        productName: "NECO Result Token",
        pin: "NECO-CARD-TOKEN-003",
        serial: null,
        credentialLabel: "Token",
      },
      {
        serviceId: "neco-everify-pin",
        productName: "NECO e-Verify PIN",
        pin: "NECO-CARD-PIN-004",
        serial: null,
        credentialLabel: "PIN",
      },
    ];

    for (const item of cases) {
      const request = await insertRequest(ctx, {
        userId: owner.user._id,
        serviceId: item.serviceId,
        pin: item.pin,
        serial: item.serial,
        reference: `SRV-${item.serviceId.toUpperCase()}-CARD`,
      });
      const response = await ctx.request
        .get(`/api/requests/${request._id.toHexString()}/pin-card`)
        .set(owner.authHeader)
        .buffer(true)
        .parse(parsePdf);

      expect(response.status, item.serviceId).toBe(200);
      expect(response.headers["content-type"], item.serviceId).toMatch(
        /application\/pdf/,
      );
      expect(response.headers["cache-control"], item.serviceId).toContain(
        "no-store",
      );
      expect(response.headers["content-disposition"], item.serviceId).toContain(
        "inline",
      );
      expect(response.headers["content-disposition"], item.serviceId).toContain(
        ".pdf",
      );
      const pdf = response.body;
      expect(pdf.subarray(0, 5).toString("ascii"), item.serviceId).toBe("%PDF-");
      expect(normalizeWhitespace(extractPdfText(pdf))).toContain(
        item.productName,
      );

      const text = normalizeWhitespace(extractPdfText(pdf));
      expect(text, item.serviceId).toContain("DosaClick");
      expect(text, item.serviceId).toContain(item.productName);
      expect(text, item.serviceId).toContain(item.pin);
      expect(text, item.serviceId).toContain(item.credentialLabel);
      expect(text, item.serviceId).toContain("How to use this card");
      expect(text, item.serviceId).toContain(
        `Reference: ${request.reference}`,
      );
      expect(text, item.serviceId).toContain("Date: 2026-03-01");
      expect(text, item.serviceId).toContain(
        buildPinCardDisclaimer("DosaClick"),
      );
      expect(pdf.toString("latin1")).toMatch(/\/Count\s+1/);
      if (item.serial) {
        expect(text, item.serviceId).toContain("SERIAL");
        expect(text, item.serviceId).toContain(item.serial);
      } else {
        expect(text, item.serviceId).not.toContain("SERIAL");
      }
    }
  });

  it("generates one card page per PIN for multi-PIN requests and skips refunded PINs", async () => {
    const owner = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
    });
    const cases = [
      {
        serviceId: "waec-checker-pin",
        productName: "WAEC Result Checker PIN",
        pins: [
          {
            pin: "MULTI-WCHK-PIN-001",
            serial: "MULTI-WSER-SERIAL-001",
          },
          {
            pin: "MULTI-WCHK-PIN-002",
            serial: "MULTI-WSER-SERIAL-002",
          },
        ],
      },
      {
        serviceId: "waec-verification-pin",
        productName: "WAEC Verification PIN",
        pins: [
          {
            pin: "MULTI-WVFY-PIN-001",
            serial: "MULTI-WVFY-SERIAL-001",
          },
          {
            pin: "MULTI-WVFY-PIN-002",
            serial: "MULTI-WVFY-SERIAL-002",
          },
        ],
      },
      {
        serviceId: "neco-token",
        productName: "NECO Result Token",
        pins: [{ pin: "MULTI-NECO-TOKEN-001" }, { pin: "MULTI-NECO-TOKEN-002" }],
      },
      {
        serviceId: "neco-everify-pin",
        productName: "NECO e-Verify PIN",
        pins: [
          { pin: "MULTI-NECO-EVERIFY-001" },
          { pin: "MULTI-NECO-EVERIFY-002" },
        ],
      },
    ];

    for (const item of cases) {
      const request = await insertMultiPinRequest(ctx, {
        userId: owner.user._id,
        serviceId: item.serviceId,
        pins: item.pins,
        reference: `SRV-MULTI-${item.serviceId.toUpperCase()}-CARD`,
      });
      const response = await ctx.request
        .get(`/api/requests/${request._id.toHexString()}/pin-card`)
        .set(owner.authHeader)
        .buffer(true)
        .parse(parsePdf);
      expect(response.status, item.serviceId).toBe(200);
      const raw = response.body.toString("latin1");
      expect(raw).toMatch(/\/Count\s+2/);
      const text = normalizeWhitespace(extractPdfText(response.body));
      expect(text, item.serviceId).toContain("Card 1 of 2");
      expect(text, item.serviceId).toContain("Card 2 of 2");
      expect(text, item.serviceId).toContain(item.productName);
      expect(text, item.serviceId).toContain(item.pins[0].pin);
      expect(text, item.serviceId).toContain(item.pins[1].pin);
      if (item.pins[0].serial) {
        expect(text, item.serviceId).toContain(item.pins[0].serial);
        expect(text, item.serviceId).toContain(item.pins[1].serial);
      }
      expect(text, item.serviceId).toContain(
        `Reference: ${request.reference}`,
      );
      expect(text, item.serviceId).toContain(
        buildPinCardDisclaimer("DosaClick"),
      );
      const audit = await ctx.db
        .collection("audit_logs")
        .findOne({
          action: "service.pin_card_generated",
          resourceId: request._id,
        });
      expect(audit.metadata.quantity).toBe(2);
    }

    const partial = await insertMultiPinRequest(ctx, {
      userId: owner.user._id,
      serviceId: "waec-checker-pin",
      pins: [
        {
          pin: "PARTIAL-REFUNDED-PIN",
          serial: "PARTIAL-REFUNDED-SERIAL",
          refunded: true,
        },
        {
          pin: "PARTIAL-ACTIVE-PIN",
          serial: "PARTIAL-ACTIVE-SERIAL",
        },
      ],
      reference: "SRV-MULTI-PARTIAL-CARD",
    });
    const partialResponse = await ctx.request
      .get(`/api/requests/${partial._id.toHexString()}/pin-card`)
      .set(owner.authHeader)
      .buffer(true)
      .parse(parsePdf);
    expect(partialResponse.status).toBe(200);
    expect(partialResponse.body.toString("latin1")).toMatch(/\/Count\s+1/);
    const partialText = normalizeWhitespace(
      extractPdfText(partialResponse.body),
    );
    expect(partialText).toContain("PARTIAL-ACTIVE-PIN");
    expect(partialText).toContain("PARTIAL-ACTIVE-SERIAL");
    expect(partialText).not.toContain("PARTIAL-REFUNDED-PIN");
    expect(partialText).not.toContain("PARTIAL-REFUNDED-SERIAL");

    const redacted = await insertMultiPinRequest(ctx, {
      userId: owner.user._id,
      serviceId: "waec-checker-pin",
      pins: [
        {
          pin: "MULTI-REDACTED-PIN-ONE",
          serial: "MULTI-REDACTED-SERIAL-ONE",
          redacted: true,
        },
        {
          pin: "MULTI-REDACTED-PIN-TWO",
          serial: "MULTI-REDACTED-SERIAL-TWO",
        },
      ],
      reference: "SRV-MULTI-REDACTED-CARD",
    });
    const redactedResponse = await ctx.request
      .get(`/api/requests/${redacted._id.toHexString()}/pin-card`)
      .set(owner.authHeader);
    expect(redactedResponse.status).toBe(410);
    expect(redactedResponse.body.error.code).toBe("PIN_CARD_REDACTED");
  });

  it("allows owners and admins, refuses other users, pending, refunded and redacted requests, and audits without values", async () => {
    const owner = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
    });
    const other = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
    });
    const staff = await createAndLogin(ctx, ctx.request, {
      role: "staff",
      emailVerified: true,
    });
    const admin = await createAndLogin(ctx, ctx.request, {
      role: "admin",
      emailVerified: true,
    });
    const pin = "CARD-AUDIT-PIN-SENTINEL";
    const serial = "CARD-AUDIT-SERIAL-SENTINEL";
    const completed = await insertRequest(ctx, {
      userId: owner.user._id,
      serviceId: "waec-checker-pin",
      pin,
      serial,
      reference: "SRV-CARD-AUTHORIZATION",
    });

    const ownerResponse = await ctx.request
      .get(`/api/requests/${completed.reference}/pin-card`)
      .set(owner.authHeader)
      .buffer(true)
      .parse(parsePdf);
    expect(ownerResponse.status).toBe(200);
    expect(normalizeWhitespace(extractPdfText(ownerResponse.body))).toContain(
      pin,
    );

    const adminResponse = await ctx.request
      .get(`/api/requests/${completed._id.toHexString()}/pin-card?download=1`)
      .set(admin.authHeader)
      .buffer(true)
      .parse(parsePdf);
    expect(adminResponse.status).toBe(200);
    expect(adminResponse.headers["content-disposition"]).toContain(
      "attachment",
    );
    expect(normalizeWhitespace(extractPdfText(adminResponse.body))).toContain(
      serial,
    );

    const otherResponse = await ctx.request
      .get(`/api/requests/${completed._id.toHexString()}/pin-card`)
      .set(other.authHeader);
    expect([403, 404]).toContain(otherResponse.status);
    expect(otherResponse.headers["content-type"]).not.toMatch(
      /application\/pdf/,
    );
    expect(JSON.stringify(otherResponse.body)).not.toContain(pin);
    expect(JSON.stringify(otherResponse.body)).not.toContain(serial);

    const staffResponse = await ctx.request
      .get(`/api/requests/${completed._id.toHexString()}/pin-card`)
      .set(staff.authHeader);
    expect([403, 404]).toContain(staffResponse.status);

    const pending = await insertRequest(ctx, {
      userId: owner.user._id,
      serviceId: "waec-checker-pin",
      status: "pending",
      reference: "SRV-CARD-PENDING",
    });
    const pendingResponse = await ctx.request
      .get(`/api/requests/${pending._id.toHexString()}/pin-card`)
      .set(owner.authHeader);
    expect(pendingResponse.status).toBe(409);
    expect(pendingResponse.headers["content-type"]).not.toMatch(
      /application\/pdf/,
    );
    expect(pendingResponse.body.error.message).toMatch(/completed/i);

    const refunded = await insertRequest(ctx, {
      userId: owner.user._id,
      serviceId: "waec-checker-pin",
      status: "refunded",
      refunded: true,
      pin: "REFUNDED-CARD-PIN-SENTINEL",
      serial: "REFUNDED-CARD-SERIAL-SENTINEL",
      reference: "SRV-CARD-REFUNDED",
    });
    const refundedResponse = await ctx.request
      .get(`/api/requests/${refunded._id.toHexString()}/pin-card`)
      .set(owner.authHeader);
    expect(refundedResponse.status).toBe(409);
    expect(refundedResponse.headers["content-type"]).not.toMatch(
      /application\/pdf/,
    );
    expect(refundedResponse.body.error.message).toMatch(/refunded/i);
    expect(JSON.stringify(refundedResponse.body)).not.toContain(
      refunded.result.pin.data,
    );

    const redacted = await insertRequest(ctx, {
      userId: owner.user._id,
      serviceId: "waec-checker-pin",
      status: "completed",
      redacted: true,
      reference: "SRV-CARD-REDACTED",
    });
    const redactedResponse = await ctx.request
      .get(`/api/requests/${redacted._id.toHexString()}/pin-card`)
      .set(owner.authHeader);
    expect(redactedResponse.status).toBe(410);
    expect(redactedResponse.headers["content-type"]).not.toMatch(
      /application\/pdf/,
    );
    expect(redactedResponse.body.error.message).toMatch(/redacted/i);

    const receipt = await ctx.request
      .get(`/api/requests/${completed._id.toHexString()}/receipt`)
      .set(owner.authHeader)
      .buffer(true)
      .parse(parsePdf);
    expect(receipt.status).toBe(200);
    const receiptText = normalizeWhitespace(
      extractPdfText(receipt.body),
    );
    expect(receiptText).not.toContain(pin);
    expect(receiptText).not.toContain(serial);

    const notifications = await ctx.request
      .get("/api/notifications")
      .set(owner.authHeader);
    expect(notifications.status).toBe(200);
    expect(JSON.stringify(notifications.body)).not.toContain(pin);
    expect(JSON.stringify(notifications.body)).not.toContain(serial);

    const auditEntries = await ctx.db
      .collection("audit_logs")
      .find({
        resourceId: {
          $in: [
            completed._id,
            pending._id,
            refunded._id,
            redacted._id,
          ],
        },
      })
      .toArray();
    expect(
      auditEntries.filter(
        (entry) => entry.action === "service.pin_card_generated",
      ),
    ).toHaveLength(2);
    expect(
      auditEntries.some(
        (entry) => entry.action === "service.pin_card_denied",
      ),
    ).toBe(true);
    const auditText = JSON.stringify(auditEntries);
    expect(auditText).not.toContain(pin);
    expect(auditText).not.toContain(serial);
    expect(JSON.stringify(ctx.logs)).not.toContain(pin);
    expect(JSON.stringify(ctx.logs)).not.toContain(serial);
  });

  it("uses BRAND_NAME from the environment and rate limits card requests", async () => {
    const owner = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
    });
    const request = await insertRequest(ctx, {
      userId: owner.user._id,
      serviceId: "neco-token",
      pin: "BRAND-CARD-TOKEN-001",
      reference: "SRV-CARD-BRAND",
    });

    const branded = buildApp(ctx, { env: { BRAND_NAME: "ExamHub" } });
    const brandedResponse = await branded.request
      .get(`/api/requests/${request._id.toHexString()}/pin-card`)
      .set(owner.authHeader)
      .buffer(true)
      .parse(parsePdf);
    expect(brandedResponse.status).toBe(200);
    const brandedText = normalizeWhitespace(
      extractPdfText(brandedResponse.body),
    );
    expect(brandedText).toContain("ExamHub");
    expect(brandedText).toContain(buildPinCardDisclaimer("ExamHub"));
    expect(brandedText).not.toContain(
      buildPinCardDisclaimer("DosaClick"),
    );

    const limited = buildApp(ctx, {
      env: { SENSITIVE_ACCESS_RATE_LIMIT_MAX: "1" },
    });
    const first = await limited.request
      .get(`/api/requests/${request._id.toHexString()}/pin-card`)
      .set(owner.authHeader)
      .buffer(true)
      .parse(parsePdf);
    expect(first.status).toBe(200);
    const second = await limited.request
      .get(`/api/requests/${request._id.toHexString()}/pin-card`)
      .set(owner.authHeader);
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe("RATE_LIMITED");
    expect(second.headers["content-type"]).not.toMatch(/application\/pdf/);
  });
});
