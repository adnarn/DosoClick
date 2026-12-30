import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";

import { encryptValue } from "../src/utils/encryption.js";
import { hashServiceInputs } from "../src/utils/hash.js";
import { redactExpiredSensitiveInputs } from "../src/services/serviceRequests.js";
import {
  createAndLogin,
  createTestContext,
  fundWalletDirect,
} from "./helpers.js";

const PIN_VALUE = "PIN-TEST-SENTINEL";
const SERIAL_VALUE = "SERIAL-TEST-SENTINEL";

let ctx;

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.cleanup();
}, 60000);

describe("PIN results", () => {
  it("encrypts completion values and only reveals them to the owner or an admin", async () => {
    const owner = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const other = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const staff = await createAndLogin(ctx, ctx.request, { role: "staff", emailVerified: true });
    const admin = await createAndLogin(ctx, ctx.request, { role: "admin", emailVerified: true });
    await fundWalletDirect(ctx, owner.user._id, 10000);

    const serviceList = await ctx.request
      .get("/api/services")
      .set(owner.authHeader);
    expect(serviceList.status).toBe(200);
    expect(JSON.stringify(serviceList.body)).not.toContain("costPrice");

    // Stock-fulfilled PIN services now sell from pin_stock. Seed a legacy
    // pending PIN request directly to verify manual completion still works.
    const pendingRequestId = new ObjectId();
    const pendingNow = new Date();
    const pendingReference = `SRV-${pendingRequestId.toHexString().toUpperCase()}`;
    await ctx.db.collection("service_requests").insertOne({
      _id: pendingRequestId,
      userId: owner.user._id,
      serviceId: "waec-checker-pin",
      resultType: "pin",
      serviceName: "Checker PIN",
      category: "waec",
      amount: 3500,
      currency: "NGN",
      reference: pendingReference,
      status: "pending",
      idempotencyKey: `pin-result-${Date.now()}`,
      maskedInputs: {
        deliveryEmail: { encrypted: false, masked: "pi***@example.test" },
      },
      sensitiveHashes: {},
      providerKey: "waec.pin",
      fulfilment: "manual",
      createdAt: pendingNow,
      updatedAt: pendingNow,
    });
    const submitted = {
      status: 200,
      body: {
        result: null,
        requestId: pendingRequestId.toHexString(),
      },
    };
    expect(submitted.body.result).toBeNull();
    const requestId = submitted.body.requestId;

    const pendingQueue = await ctx.request
      .get("/api/staff/queue?status=pending")
      .set(staff.authHeader);
    expect(pendingQueue.status).toBe(200);
    expect(
      pendingQueue.body.requests.find((item) => item.id === requestId).result,
    ).toBeNull();
    expect(
      pendingQueue.body.requests.find((item) => item.id === requestId)
        .resultType,
    ).toBe("pin");

    const claimed = await ctx.request
      .post(`/api/staff/queue/${requestId}/claim`)
      .set(staff.authHeader)
      .send({});
    expect(claimed.status).toBe(200);

    const emailLog = vi.spyOn(console, "log").mockImplementation(() => {});
    const completed = await ctx.request
      .post(`/api/staff/queue/${requestId}/complete`)
      .set(staff.authHeader)
      .send({ result: { serial: SERIAL_VALUE, pin: PIN_VALUE } });
    const emailOutput = emailLog.mock.calls.flat().join("\n");
    emailLog.mockRestore();

    expect(completed.status).toBe(200);
    expect(emailOutput).not.toContain(PIN_VALUE);
    expect(emailOutput).not.toContain(SERIAL_VALUE);
    expect(JSON.stringify(completed.body)).not.toContain(PIN_VALUE);
    expect(JSON.stringify(completed.body)).not.toContain(SERIAL_VALUE);
    expect(JSON.stringify(completed.body)).not.toContain("costPrice");

    const requestObjectId = new ObjectId(requestId);
    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ _id: requestObjectId });
    expect(stored.resultType).toBe("pin");
    expect(stored.result.pin.encrypted).toBe(true);
    expect(stored.result.serial.encrypted).toBe(true);
    expect(JSON.stringify(stored.result)).not.toContain(PIN_VALUE);
    expect(JSON.stringify(stored.result)).not.toContain(SERIAL_VALUE);
    expect(stored.sensitiveHashes).not.toHaveProperty("pin");
    expect(stored.sensitiveHashes).not.toHaveProperty("serial");
    expect(
      hashServiceInputs(
        [
          { name: "pin", sensitive: true },
          { name: "serial", sensitive: true },
          { name: "pinCode", sensitive: true },
          { name: "serialNumber", sensitive: true },
        ],
        {
          pin: PIN_VALUE,
          serial: SERIAL_VALUE,
          pinCode: PIN_VALUE,
          serialNumber: SERIAL_VALUE,
        },
        ctx.config.identifierHashSecret,
      ),
    ).toEqual({});

    const pinList = await ctx.request
      .get("/api/services/waec-checker-pin/requests")
      .set(owner.authHeader);
    const history = await ctx.request
      .get("/api/services/history")
      .set(owner.authHeader);
    const staffQueue = await ctx.request
      .get("/api/staff/queue?status=completed")
      .set(staff.authHeader);
    const adminList = await ctx.request
      .get("/api/admin/requests")
      .set(admin.authHeader);
    const adminDetail = await ctx.request
      .get(`/api/admin/requests/${requestId}`)
      .set(admin.authHeader);
    const notifications = await ctx.request
      .get("/api/notifications")
      .set(owner.authHeader);
    const receipt = await ctx.request
      .get(`/api/requests/${requestId}/receipt`)
      .set(owner.authHeader);

    expect(pinList.body.requests[0]).toMatchObject({
      status: "completed",
      message: "PIN ready",
      hasResult: true,
    });
    expect(adminList.body.requests[0]).toMatchObject({
      serviceId: "waec-checker-pin",
      resultType: "pin",
    });
    expect(adminDetail.body.request).toMatchObject({
      serviceId: "waec-checker-pin",
      resultType: "pin",
    });
    expect(receipt.status).toBe(200);
    const receiptText = Buffer.isBuffer(receipt.body)
      ? receipt.body.toString("utf8")
      : String(receipt.body);

    const responses = [
      serviceList.body,
      submitted.body,
      completed.body,
      pinList.body,
      history.body,
      staffQueue.body,
      adminList.body,
      adminDetail.body,
      notifications.body,
    ];
    for (const response of responses) {
      expect(JSON.stringify(response)).not.toContain(PIN_VALUE);
      expect(JSON.stringify(response)).not.toContain(SERIAL_VALUE);
      expect(JSON.stringify(response)).not.toContain("costPrice");
    }
    expect(receiptText).not.toContain(PIN_VALUE);
    expect(receiptText).not.toContain(SERIAL_VALUE);
    expect(receiptText).not.toContain("costPrice");

    const ownerReveal = await ctx.request
      .get(`/api/requests/${stored.reference}/pin`)
      .set(owner.authHeader);
    expect(ownerReveal.status).toBe(200);
    expect(ownerReveal.body).toEqual({
      success: true,
      pin: PIN_VALUE,
      serial: SERIAL_VALUE,
    });

    const deniedReveal = await ctx.request
      .get(`/api/requests/${requestId}/pin`)
      .set(other.authHeader);
    expect([403, 404]).toContain(deniedReveal.status);

    const adminReveal = await ctx.request
      .get(`/api/requests/${requestId}/pin`)
      .set(admin.authHeader);
    expect(adminReveal.status).toBe(200);
    expect(adminReveal.body).toEqual(ownerReveal.body);

    const auditEntries = await ctx.db
      .collection("audit_logs")
      .find({ resourceId: requestObjectId })
      .toArray();
    expect(
      auditEntries.filter((entry) => entry.action === "service.pin_revealed"),
    ).toHaveLength(2);
    expect(
      auditEntries.some(
        (entry) => entry.action === "service.pin_reveal_denied",
      ),
    ).toBe(true);
    expect(JSON.stringify(auditEntries)).not.toContain(PIN_VALUE);
    expect(JSON.stringify(auditEntries)).not.toContain(SERIAL_VALUE);
    expect(JSON.stringify(ctx.logs)).not.toContain(PIN_VALUE);
    expect(JSON.stringify(ctx.logs)).not.toContain(SERIAL_VALUE);
  });

  it("redacts PIN and serial ciphertext after the configured retention period", async () => {
    expect(ctx.config.pinRetentionDays).toBe(90);
    const owner = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const now = new Date();
    const completedAt = new Date(now.getTime() - 91 * 24 * 60 * 60 * 1000);
    const requestId = new ObjectId();
    const encryptedResultField = (value) => ({
      encrypted: true,
      masked: "[REDACTED]",
      ...encryptValue(value, ctx.config.fieldEncryptionKey),
    });

    await ctx.db.collection("service_requests").insertOne({
      _id: requestId,
      userId: owner.user._id,
      serviceId: "waec-checker-pin",
      serviceName: "Checker PIN",
      resultType: "pin",
      status: "completed",
      amount: 3500,
      result: {
        type: "pin",
        title: "PIN ready",
        pin: encryptedResultField(PIN_VALUE),
        serial: encryptedResultField(SERIAL_VALUE),
      },
      createdAt: new Date(completedAt.getTime() - 60 * 60 * 1000),
      completedAt,
      updatedAt: completedAt,
    });

    const redacted = await redactExpiredSensitiveInputs(ctx.db, {
      retentionDays: ctx.config.sensitiveInputRetentionDays,
      pinRetentionDays: ctx.config.pinRetentionDays,
      now,
    });
    expect(redacted).toBeGreaterThan(0);

    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ _id: requestId });
    for (const field of ["pin", "serial"]) {
      expect(stored.result[field]).toMatchObject({
        encrypted: true,
        redacted: true,
        masked: "[REDACTED]",
      });
      expect(stored.result[field]).not.toHaveProperty("iv");
      expect(stored.result[field]).not.toHaveProperty("data");
      expect(stored.result[field]).not.toHaveProperty("authTag");
    }

    const reveal = await ctx.request
      .get(`/api/requests/${requestId.toHexString()}/pin`)
      .set(owner.authHeader);
    expect(reveal.status).toBe(404);
    expect(JSON.stringify(stored.result)).not.toContain(PIN_VALUE);
    expect(JSON.stringify(stored.result)).not.toContain(SERIAL_VALUE);
  });

  it("redacts every PIN entry in a multi-PIN result after the retention period", async () => {
    const owner = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const now = new Date();
    const completedAt = new Date(now.getTime() - 91 * 24 * 60 * 60 * 1000);
    const requestId = new ObjectId();
    const encryptedResultField = (value) => ({
      encrypted: true,
      masked: "[REDACTED]",
      ...encryptValue(value, ctx.config.fieldEncryptionKey),
    });
    const multiPinValues = [
      "MULTI-RETENTION-PIN-ONE",
      "MULTI-RETENTION-PIN-TWO",
    ];
    const multiSerialValues = [
      "MULTI-RETENTION-SERIAL-ONE",
      "MULTI-RETENTION-SERIAL-TWO",
    ];

    await ctx.db.collection("service_requests").insertOne({
      _id: requestId,
      userId: owner.user._id,
      serviceId: "waec-checker-pin",
      serviceName: "Checker PIN",
      resultType: "pin",
      status: "completed",
      amount: 7000,
      quantity: 2,
      result: {
        type: "pin",
        title: "PIN ready",
        quantity: 2,
        pins: multiPinValues.map((pinValue, index) => ({
          pin: encryptedResultField(pinValue),
          serial: encryptedResultField(multiSerialValues[index]),
          refunded: index === 0,
        })),
      },
      createdAt: new Date(completedAt.getTime() - 60 * 60 * 1000),
      completedAt,
      updatedAt: completedAt,
    });

    const redacted = await redactExpiredSensitiveInputs(ctx.db, {
      retentionDays: ctx.config.sensitiveInputRetentionDays,
      pinRetentionDays: ctx.config.pinRetentionDays,
      now,
    });
    expect(redacted).toBeGreaterThan(0);

    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ _id: requestId });
    expect(stored.result.pins).toHaveLength(2);
    expect(stored.result.quantity).toBe(2);
    for (const entry of stored.result.pins) {
      for (const field of ["pin", "serial"]) {
        expect(entry[field]).toMatchObject({
          encrypted: true,
          redacted: true,
          masked: "[REDACTED]",
        });
        expect(entry[field]).not.toHaveProperty("iv");
        expect(entry[field]).not.toHaveProperty("data");
        expect(entry[field]).not.toHaveProperty("authTag");
      }
    }
    const reveal = await ctx.request
      .get(`/api/requests/${requestId.toHexString()}/pin`)
      .set(owner.authHeader);
    expect(reveal.status).toBe(404);
    const storedText = JSON.stringify(stored.result);
    for (const value of [...multiPinValues, ...multiSerialValues]) {
      expect(storedText).not.toContain(value);
    }
  });
});
