import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { ObjectId } from "mongodb";

import {
  AUTO_SERVICE_IDS,
  STOCK_SERVICE_IDS,
  defaultCatalogue,
} from "../src/config/catalogue.js";
import { loadConfig } from "../src/config/env.js";
import { validateServiceInputs } from "../src/config/serviceValidation.js";
import {
  AUTO_SERVICE_IDS as CLIENT_AUTO_SERVICE_IDS,
  STOCK_SERVICE_IDS as CLIENT_STOCK_SERVICE_IDS,
  services as clientCatalogueServices,
} from "../../client/src/config/services.js";
import { addSinglePinStockItem } from "../src/services/pinStock.js";
import {
  PROVIDER_METHODS,
  createProviderAdapter,
} from "../src/providers/base.js";
import mockAdapter from "../src/providers/mockAdapter.js";
import {
  backfillServiceRequestReferences,
  redactExpiredSensitiveInputs,
} from "../src/services/serviceRequests.js";
import {
  displayServiceInputs,
  maskServiceInputs,
} from "../src/utils/encryption.js";
import { maskServiceInputs as maskPlainServiceInputs } from "../src/utils/mask.js";
import { hashServiceInputs } from "../src/utils/hash.js";
import { makeConfig } from "./helpers.js";
import {
  buildApp,
  createAndLogin,
  createTestContext,
  fundWalletDirect,
} from "./helpers.js";

let ctx;

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.cleanup();
}, 60000);

const makeSpyAdapter = () => {
  const adapter = {};
  PROVIDER_METHODS.forEach((method) => {
    adapter[method] = vi.fn(mockAdapter[method]);
  });
  return createProviderAdapter(adapter);
};

const totalAdapterCalls = (adapter) =>
  PROVIDER_METHODS.reduce(
    (total, method) => total + (adapter[method]?.mock?.calls?.length || 0),
    0,
  );

const VALID_INPUT_VALUES = {
  nin: "12345678901",
  bvn: "22345678901",
  phone: "08012345678",
  examNumber: "12345678",
  registrationNumber: "1234567890AB",
  regNumber: "1234567890AB",
  year: "2025",
  examYear: "2025",
  verificationCode: "CODE1234",
  candidateName: "Ada Lovelace",
  firstName: "Ada",
  lastName: "Lovelace",
  dateOfBirth: "1990-01-01",
  modNumber: "MOD12345",
  network: "MTN",
  bundle: "1GB",
  email: "user@example.com",
  identifier: "NYSC12345",
  password: "Password123!",
};

const optionValue = (option) =>
  typeof option === "string" ? option : option?.value;

const buildValidInputs = (service) =>
  Object.fromEntries(
    (service.inputs || []).map((field) => {
      const value =
        Array.isArray(field.options) && field.options.length > 0
          ? optionValue(field.options[0])
          : field.validation === "examNumber10"
            ? "0123456789"
            : VALID_INPUT_VALUES[field.name];
      if (value === undefined) {
        throw new Error(`Missing test input value for field ${field.name}`);
      }
      return [field.name, value];
    }),
  );

const INVALID_INPUT_VALUES = {
  nin: "123",
  bvn: "123",
  phone: "123",
  email: "not-an-email",
  examNumber: "!",
  registrationNumber: "!",
  regNumber: "!",
  year: "1800",
  examYear: "1800",
  verificationCode: "!",
  name: "!",
  firstName: "!",
  lastName: "!",
  dateOfBirth: "not-a-date",
  modNumber: "!",
  network: "Unknown",
  bundle: "Unknown",
  serviceType: "Unknown",
  examType: "Unknown",
  identifier: "!",
  password: "short",
};

const REQUESTED_SERVICE_IDS = [
  "waec-checker-pin",
  "waec-result-check",
  "waec-verification-pin",
  "waec-verification",
  "neco-token",
  "neco-result-check",
  "neco-everify-pin",
  "nbais-result-check",
  "jamb-admission-status",
  "jamb-admission-letter",
  "jamb-original-result",
  "jamb-olevel-upload",
  "nysc-services",
];

const buildInvalidInputs = (service) =>
  Object.fromEntries(
    (service.inputs || []).map((field) => [
      field.name,
      INVALID_INPUT_VALUES[field.name] ?? "!",
    ]),
  );

const dumpDatabase = async (db) => {
  const collections = await db.listCollections().toArray();
  const dump = {};
  for (const collection of collections) {
    dump[collection.name] = await db
      .collection(collection.name)
      .find({})
      .toArray();
  }
  return JSON.stringify(dump);
};

const makeServiceRequestDoc = ({
  userId,
  reference,
  status = "completed",
  createdAt = new Date(),
  ...overrides
}) => ({
  _id: new ObjectId(),
  userId,
  idempotencyKey: `endpoint-test-${new ObjectId().toHexString()}`,
  serviceId: "nin-verification",
  serviceName: "NIN Verification",
  status,
  providerReference: reference,
  maskedInputs: {
    nin: {
      encrypted: true,
      masked: "12*******01",
      iv: "dGVzdGl2",
      data: "ZW5jcnlwdGVk",
      authTag: "dGVzdHRhZw==",
    },
  },
  amount: 1000,
  result: status === "completed" ? { message: "Request completed." } : undefined,
  createdAt,
  updatedAt: createdAt,
  ...overrides,
});

const seedStockItem = async ({ serviceId, pin, serial }) =>
  addSinglePinStockItem({
    db: ctx.db,
    config: ctx.config,
    actor: { id: new ObjectId(), role: "admin" },
    serviceId,
    pin,
    serial,
    batch: "test-batch",
  });

describe("services endpoint", () => {
  it("ignores legacy delivery fields sent on a new stock PIN purchase", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 5000);
    const deliveryEmail = "delivery-sentinel@example.test";
    const deliveryPhone = "08012345678";
    await seedStockItem({
      serviceId: "waec-checker-pin",
      pin: `MASK-PIN-${Date.now()}`,
      serial: `MASK-SERIAL-${Date.now()}`,
    });

    const submitted = await ctx.request
      .post("/api/services/waec-checker-pin")
      .set(user.authHeader)
      .set("Idempotency-Key", `masked-service-${Date.now()}`)
      .send({ inputs: { deliveryEmail, deliveryPhone } });

    expect(submitted.status).toBe(200);
    expect(submitted.body.maskedInputs).toEqual({});
    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(submitted.body.requestId) });
    expect(stored.maskedInputs).toEqual({});
    expect(JSON.stringify(submitted.body)).not.toContain(deliveryEmail);
    expect(JSON.stringify(submitted.body)).not.toContain(deliveryPhone);

    const history = await ctx.request
      .get("/api/services/history")
      .set(user.authHeader);
    expect(history.status).toBe(200);
    expect(JSON.stringify(history.body)).not.toContain(deliveryEmail);
    expect(JSON.stringify(history.body)).not.toContain(deliveryPhone);

    const receipt = await ctx.request
      .get(`/api/requests/${submitted.body.requestId}/receipt`)
      .set(user.authHeader);
    expect(receipt.status).toBe(200);
    const receiptText = Buffer.isBuffer(receipt.body)
      ? receipt.body.toString("utf8")
      : String(receipt.body);
    expect(receiptText).not.toContain(deliveryEmail);
    expect(receiptText).not.toContain(deliveryPhone);
  });

  it("still displays stored legacy delivery details across lists, admin/staff views and receipts", async () => {
    const owner = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const admin = await createAndLogin(ctx, ctx.request, {
      role: "admin",
      emailVerified: true,
    });
    const staff = await createAndLogin(ctx, ctx.request, {
      role: "staff",
      emailVerified: true,
    });
    const rawEmail = "delivery-sentinel@example.test";
    const rawPhone = "08012345678";
    const maskedEmail = "de***@example.test";
    const maskedPhone = "08*******78";
    const requestId = new ObjectId();
    const now = new Date();
    await ctx.db.collection("service_requests").insertOne({
      _id: requestId,
      userId: owner.user._id,
      serviceId: "waec-checker-pin",
      resultType: "pin",
      serviceName: "Checker PIN",
      category: "waec",
      amount: 3500,
      currency: "NGN",
      reference: `SRV-${requestId.toHexString().toUpperCase()}`,
      status: "pending",
      idempotencyKey: `legacy-delivery-${Date.now()}-${Math.random()}`,
      maskedInputs: {
        deliveryEmail: { encrypted: false, masked: maskedEmail },
        deliveryPhone: { encrypted: false, masked: maskedPhone },
      },
      sensitiveHashes: {},
      providerKey: "waec.pin",
      fulfilment: "manual",
      createdAt: now,
      updatedAt: now,
    });

    const pinList = await ctx.request
      .get("/api/services/waec-checker-pin/requests")
      .set(owner.authHeader);
    const history = await ctx.request
      .get("/api/services/history")
      .set(owner.authHeader);
    const adminList = await ctx.request
      .get("/api/admin/requests")
      .set(admin.authHeader);
    const adminDetail = await ctx.request
      .get(`/api/admin/requests/${requestId.toHexString()}`)
      .set(admin.authHeader);
    const staffQueue = await ctx.request
      .get("/api/staff/queue?status=pending")
      .set(staff.authHeader);
    const receipt = await ctx.request
      .get(`/api/requests/${requestId.toHexString()}/receipt`)
      .set(owner.authHeader);

    for (const response of [
      pinList,
      history,
      adminList,
      adminDetail,
      staffQueue,
    ]) {
      expect(response.status).toBe(200);
      const text = JSON.stringify(response.body);
      expect(text).toContain(maskedEmail);
      expect(text).toContain(maskedPhone);
      expect(text).not.toContain(rawEmail);
      expect(text).not.toContain(rawPhone);
    }
    expect(pinList.body.requests[0].maskedInputs).toEqual({
      deliveryEmail: maskedEmail,
      deliveryPhone: maskedPhone,
    });
    expect(history.body.entries[0].maskedInputs).toEqual({
      deliveryEmail: maskedEmail,
      deliveryPhone: maskedPhone,
    });
    expect(adminDetail.body.request.maskedInputs).toEqual({
      deliveryEmail: maskedEmail,
      deliveryPhone: maskedPhone,
    });
    expect(receipt.status).toBe(200);
    const receiptText = Buffer.isBuffer(receipt.body)
      ? receipt.body.toString("utf8")
      : String(receipt.body);
    expect(receiptText).toContain(`deliveryEmail: ${maskedEmail}`);
    expect(receiptText).toContain(`deliveryPhone: ${maskedPhone}`);
    expect(receiptText).not.toContain(rawEmail);
    expect(receiptText).not.toContain(rawPhone);
  });

  it("encrypts and fully redacts password fields using the separate three-day retention", async () => {
    const password = "password-sentinel-for-test";
    const storedInputs = maskServiceInputs(
      [
        {
          name: "portalPassword",
          type: "password",
          validation: "password",
        },
      ],
      { portalPassword: password },
      "0123456789abcdef0123456789abcdef",
    );

    expect(storedInputs.portalPassword.encrypted).toBe(true);
    expect(storedInputs.portalPassword.authTag).toBeTruthy();
    expect(JSON.stringify(storedInputs)).not.toContain(password);
    expect(displayServiceInputs(storedInputs)).toEqual({
      portalPassword: "[REDACTED]",
    });
    expect(
      hashServiceInputs(
        [{ name: "portalPassword", type: "password", sensitive: true }],
        { portalPassword: password },
        "identifier-hash-test-secret",
      ),
    ).toEqual({});

    const validationOnlyPassword = maskServiceInputs(
      [{ name: "secret", validation: "password" }],
      { secret: password },
      "0123456789abcdef0123456789abcdef",
    );
    expect(validationOnlyPassword.secret).toMatchObject({
      encrypted: true,
      redactOnDisplay: true,
      masked: "[REDACTED]",
    });
    expect(displayServiceInputs(validationOnlyPassword)).toEqual({
      secret: "[REDACTED]",
    });
    expect(
      hashServiceInputs(
        [{ name: "secret", validation: "password", sensitive: true }],
        { secret: password },
        "identifier-hash-test-secret",
      ),
    ).toEqual({});
    expect(
      maskPlainServiceInputs(
        [{ name: "secret", validation: "password" }],
        { secret: password },
      ),
    ).toEqual({ secret: "[REDACTED]" });

    const config = loadConfig({
      NODE_ENV: "test",
      JWT_ACCESS_SECRET: "a".repeat(32),
      JWT_REFRESH_SECRET: "b".repeat(32),
      IDENTIFIER_HASH_SECRET: "c".repeat(32),
    });
    expect(config.sensitiveInputRetentionDays).toBe(3);
    expect(config.fundingFeeNaira).toBe(0);

    const now = new Date();
    const requestId = new ObjectId();
    await ctx.db.collection("service_requests").insertOne({
      _id: requestId,
      createdAt: new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000 - 1),
      maskedInputs: storedInputs,
    });
    await redactExpiredSensitiveInputs(ctx.db, { now });
    const redactedRequest = await ctx.db
      .collection("service_requests")
      .findOne({ _id: requestId });

    expect(redactedRequest.maskedInputs.portalPassword).toMatchObject({
      encrypted: true,
      redacted: true,
      masked: "[REDACTED]",
    });
    expect(redactedRequest.maskedInputs.portalPassword).not.toHaveProperty("iv");
    expect(redactedRequest.maskedInputs.portalPassword).not.toHaveProperty("data");
    expect(redactedRequest.maskedInputs.portalPassword).not.toHaveProperty("authTag");
  });

  it("returns only the authenticated user's requests with masked inputs", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const anotherUser = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const rawInput = "raw-input-sentinel-from-test";
    const createdAt = new Date("2026-01-03T10:00:00.000Z");
    const updatedAt = new Date("2026-01-03T10:05:00.000Z");

    await ctx.db.collection("service_requests").insertMany([
      makeServiceRequestDoc({
        userId: user.user._id,
        reference: "SHARED-REFERENCE",
        createdAt,
        updatedAt,
        inputs: { nin: rawInput },
        sensitiveHashes: { nin: "a".repeat(64) },
        refundReference: "REFUND-USER",
      }),
      makeServiceRequestDoc({
        userId: anotherUser.user._id,
        reference: "SHARED-REFERENCE",
        inputs: { nin: "another-user-input-sentinel" },
      }),
      makeServiceRequestDoc({
        userId: user.user._id,
        serviceId: "bvn-verification",
        serviceName: "BVN Verification",
        reference: "ANOTHER-SERVICE",
      }),
    ]);

    const response = await ctx.request
      .get("/api/services/nin-verification/requests")
      .set(user.authHeader);

    expect(response.status).toBe(200);
    expect(response.body.pagination).toMatchObject({
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });
    expect(response.body.requests).toEqual([
      {
        reference: "SHARED-REFERENCE",
        serviceName: "NIN Verification",
        status: "completed",
        maskedInputs: { nin: "12*******01" },
        message: "Request completed.",
        refundReference: "REFUND-USER",
        price: 1000,
        quantity: 1,
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
        hasResult: true,
      },
    ]);
    expect(JSON.stringify(response.body)).not.toContain(rawInput);
    expect(JSON.stringify(response.body)).not.toContain(
      "another-user-input-sentinel",
    );
  });

  it("filters by status and reference search, and paginates results", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const anotherUser = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const baseTime = new Date("2026-02-01T10:00:00.000Z");

    await ctx.db.collection("service_requests").insertMany([
      makeServiceRequestDoc({
        userId: user.user._id,
        reference: "PAGE-REF-ALPHA",
        createdAt: new Date(baseTime.getTime() + 3000),
      }),
      makeServiceRequestDoc({
        userId: user.user._id,
        reference: "PAGE-REF-BETA",
        createdAt: new Date(baseTime.getTime() + 2000),
      }),
      makeServiceRequestDoc({
        userId: user.user._id,
        reference: "PAGE-REF-GAMMA",
        status: "pending",
        createdAt: new Date(baseTime.getTime() + 1000),
      }),
      makeServiceRequestDoc({
        userId: user.user._id,
        reference: "PAGE-REF-DELTA",
        status: "rejected",
        createdAt: new Date(baseTime.getTime() + 500),
      }),
      makeServiceRequestDoc({
        userId: user.user._id,
        reference: "PAGE-REF-EPSILON",
        status: "refunded",
        createdAt: new Date(baseTime.getTime() + 250),
      }),
      makeServiceRequestDoc({
        userId: anotherUser.user._id,
        reference: "PAGE-REF-OTHER",
        createdAt: new Date(baseTime.getTime() + 4000),
      }),
    ]);

    const response = await ctx.request
      .get(
        "/api/services/nin-verification/requests?status=completed&search=page-ref&page=2&limit=1",
      )
      .set(user.authHeader);

    expect(response.status).toBe(200);
    expect(response.body.pagination).toEqual({
      page: 2,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
    expect(response.body.requests).toHaveLength(1);
    expect(response.body.requests[0].reference).toBe("PAGE-REF-BETA");

    const failed = await ctx.request
      .get(
        "/api/services/nin-verification/requests?status=failed&search=page-ref",
      )
      .set(user.authHeader);
    expect(failed.status).toBe(200);
    expect(failed.body.pagination.total).toBe(2);
    expect(failed.body.requests.map((request) => request.status).sort()).toEqual(
      ["refunded", "rejected"].sort(),
    );
  });

  it("debits server-side price, encrypts NIN with a salted hash, and audits the request", async () => {
    ctx.logs.length = 0;
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 5000);
    const rawNin = "12345678901";
    const key = `success-${Date.now()}`;

    const response = await ctx.request
      .post("/api/services/nin-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", key)
      .send({
        inputs: { nin: rawNin },
        price: 1,
        amount: 1,
        serviceId: "something-else",
      });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.serviceId).toBe("nin-verification");
    expect(response.body.amount).toBe(1000);
    expect(response.body.currency).toBe("NGN");
    expect(response.body.balance).toBe(4000);
    expect(response.body.reference).toMatch(/^SRV-/);
    expect(response.body.reference).toBe(
      `SRV-${response.body.requestId.toUpperCase()}`,
    );
    expect(response.body.providerReference).toMatch(/^MOCK-NIN-/);
    expect(response.body.result.mock).toBe(true);
    expect(response.body.result.message).toMatch(/mock|not real/i);
    expect(response.body.maskedInputs.nin).toBe("12*******01");
    expect(JSON.stringify(response.body)).not.toContain(rawNin);

    const wallet = await ctx.db
      .collection("wallets")
      .findOne({ userId: user.user._id });
    expect(wallet.balanceKobo).toBe(400000);

    const transactions = await ctx.db
      .collection("transactions")
      .find({ userId: user.user._id, type: "debit" })
      .toArray();
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({
      type: "debit",
      amountKobo: 100000,
      balanceBeforeKobo: 500000,
      balanceAfterKobo: 400000,
      idempotencyKey: key,
      reason: "service_purchase",
    });

    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ idempotencyKey: key });
    expect(stored.status).toBe("completed");
    expect(stored.amount).toBe(1000);
    expect(stored.reference).toBe(response.body.reference);
    expect(stored.providerReference).toBe(response.body.providerReference);
    expect(stored.maskedInputs.nin).toMatchObject({
      encrypted: true,
      masked: "12*******01",
      iv: expect.any(String),
      data: expect.any(String),
      authTag: expect.any(String),
    });
    expect(stored.sensitiveHashes.nin).toMatch(/^[a-f0-9]{64}$/);
    expect(stored.sensitiveHashes.nin).not.toContain(rawNin);
    expect(stored.sensitiveHashes.nin).not.toBe(rawNin);
    expect(JSON.stringify(stored)).not.toContain(rawNin);
    expect(JSON.stringify(stored.result)).not.toContain(rawNin);

    const audits = await ctx.db
      .collection("audit_logs")
      .find({ actorId: user.user._id })
      .toArray();
    const actions = audits.map((entry) => entry.action);
    expect(actions).toContain("service.requested");
    expect(actions).toContain("service.completed");
    expect(audits.every((entry) => entry.actorRole === "user")).toBe(true);
    expect(JSON.stringify(audits)).not.toContain(rawNin);

    expect(await dumpDatabase(ctx.db)).not.toContain(rawNin);
    expect(ctx.logs.join("")).not.toContain(rawNin);

    const history = await ctx.request
      .get("/api/services/history")
      .set(user.authHeader);
    expect(history.status).toBe(200);
    expect(history.body.entries).toHaveLength(1);
    expect(history.body.entries[0]).toMatchObject({
      serviceId: "nin-verification",
      serviceName: "NIN Verification V1",
      amount: 1000,
      currency: "NGN",
      status: "completed",
      maskedInputs: { nin: "12*******01" },
      mock: true,
    });
    expect(history.body.entries[0]).not.toHaveProperty("sensitiveHashes");
    expect(JSON.stringify(history.body)).not.toContain(rawNin);
  });

  it("produces the same salted hash for duplicate detection and a different hash for another value", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 10000);
    const rawNin = "98765432109";

    for (const key of [`dup-a-${Date.now()}`, `dup-b-${Date.now()}`]) {
      const res = await ctx.request
        .post("/api/services/nin-verification")
        .set(user.authHeader)
        .set("Idempotency-Key", key)
        .send({ inputs: { nin: rawNin } });
      expect(res.status).toBe(200);
    }

    const docs = await ctx.db
      .collection("service_requests")
      .find({ userId: user.user._id })
      .toArray();
    expect(docs).toHaveLength(2);
    expect(docs[0].sensitiveHashes.nin).toBe(docs[1].sensitiveHashes.nin);
    expect(docs[0].maskedInputs.nin).toMatchObject({
      encrypted: true,
      masked: "98*******09",
      iv: expect.any(String),
      data: expect.any(String),
      authTag: expect.any(String),
    });

    await fundWalletDirect(ctx, user.user._id, 5000);
    const different = await ctx.request
      .post("/api/services/nin-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", `dup-c-${Date.now()}`)
      .send({ inputs: { nin: "11111111111" } });
    expect(different.status).toBe(200);
    const third = await ctx.db
      .collection("service_requests")
      .findOne({ idempotencyKey: { $regex: /^dup-c-/ } });
    expect(third.sensitiveHashes.nin).not.toBe(docs[0].sensitiveHashes.nin);
  });

  it("validates inputs and requires an Idempotency-Key without debiting", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 5000);
    const providerAdapter = makeSpyAdapter();
    const built = buildApp(ctx, { providerAdapter });

    const invalid = await built.request
      .post("/api/services/nin-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", `invalid-${Date.now()}`)
      .send({ inputs: { nin: "12345" } });
    expect(invalid.status).toBe(422);
    expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    expect(invalid.body.error.details.fields.nin).toMatch(/11-digit/);
    expect(JSON.stringify(invalid.body)).not.toContain("12345");

    const missingKey = await built.request
      .post("/api/services/nin-verification")
      .set(user.authHeader)
      .send({ inputs: { nin: "12345678901" } });
    expect(missingKey.status).toBe(400);
    expect(missingKey.body.error.code).toBe("IDEMPOTENCY_KEY_REQUIRED");

    const missingInputs = await built.request
      .post("/api/services/nin-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", `no-inputs-${Date.now()}`)
      .send({});
    expect(missingInputs.status).toBe(422);
    expect(missingInputs.body.error.code).toBe("VALIDATION_ERROR");

    const wallet = await ctx.db
      .collection("wallets")
      .findOne({ userId: user.user._id });
    expect(wallet.balanceKobo).toBe(500000);
    const debits = await ctx.db
      .collection("transactions")
      .countDocuments({ userId: user.user._id, type: "debit" });
    expect(debits).toBe(0);
    expect(providerAdapter.verifyNin).not.toHaveBeenCalled();
  });

  it("rejects insufficient balance and unknown or non-requestable services", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const providerAdapter = makeSpyAdapter();
    const built = buildApp(ctx, { providerAdapter });

    const insufficient = await built.request
      .post("/api/services/nin-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", `broke-${Date.now()}`)
      .send({ inputs: { nin: "12345678901" } });
    expect(insufficient.status).toBe(402);
    expect(insufficient.body.error.code).toBe("INSUFFICIENT_BALANCE");
    expect(providerAdapter.verifyNin).not.toHaveBeenCalled();

    const transactions = await ctx.db
      .collection("transactions")
      .countDocuments({ userId: user.user._id, type: "debit" });
    expect(transactions).toBe(0);

    const unknown = await built.request
      .post("/api/services/does-not-exist")
      .set(user.authHeader)
      .set("Idempotency-Key", `unknown-${Date.now()}`)
      .send({ inputs: {} });
    expect(unknown.status).toBe(404);

    const notRequestable = await built.request
      .post("/api/services/team-management")
      .set(user.authHeader)
      .set("Idempotency-Key", `team-${Date.now()}`)
      .send({ inputs: {} });
    expect(notRequestable.status).toBe(400);
    expect(notRequestable.body.error.code).toBe("SERVICE_NOT_REQUESTABLE");
  });

  it("prevents double debits when the same Idempotency-Key is replayed", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 5000);
    const providerAdapter = makeSpyAdapter();
    const built = buildApp(ctx, { providerAdapter });
    const key = `replay-${Date.now()}`;
    const payload = { inputs: { nin: "12345678901" } };

    const first = await built.request
      .post("/api/services/nin-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", key)
      .send(payload);
    expect(first.status).toBe(200);

    const second = await built.request
      .post("/api/services/nin-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", key)
      .send(payload);
    expect(second.status).toBe(200);
    expect(second.body.idempotentReplay).toBe(true);
    expect(second.body.requestId).toBe(first.body.requestId);
    expect(second.body.reference).toBe(first.body.reference);
    expect(second.body.balance).toBe(4000);

    expect(providerAdapter.verifyNin).toHaveBeenCalledTimes(1);
    const debits = await ctx.db
      .collection("transactions")
      .find({ userId: user.user._id, type: "debit" })
      .toArray();
    expect(debits).toHaveLength(1);
    expect(await ctx.db.collection("service_requests").countDocuments({
      userId: user.user._id,
    })).toBe(1);
    const wallet = await ctx.db
      .collection("wallets")
      .findOne({ userId: user.user._id });
    expect(wallet.balanceKobo).toBe(400000);
    const history = await built.request
      .get("/api/services/history")
      .set(user.authHeader);
    expect(history.body.entries).toHaveLength(1);
  });

  it("prevents double debits under concurrent requests with the same Idempotency-Key", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 5000);
    const providerAdapter = makeSpyAdapter();
    const built = buildApp(ctx, { providerAdapter });
    const key = `concurrent-${Date.now()}`;

    const send = () =>
      built.request
        .post("/api/services/nin-verification")
        .set(user.authHeader)
        .set("Idempotency-Key", key)
        .send({ inputs: { nin: "12345678901" } });

    const responses = await Promise.all([send(), send()]);
    const statuses = responses.map((res) => res.status).sort();
    expect([200, 200].includes(statuses[0]) || statuses[0] === 409).toBe(true);
    expect(statuses.every((status) => [200, 409].includes(status))).toBe(true);

    expect(providerAdapter.verifyNin).toHaveBeenCalledTimes(1);
    const debits = await ctx.db
      .collection("transactions")
      .find({ userId: user.user._id, type: "debit" })
      .toArray();
    expect(debits).toHaveLength(1);
    const wallet = await ctx.db
      .collection("wallets")
      .findOne({ userId: user.user._id });
    expect(wallet.balanceKobo).toBe(400000);
  });

  it("refunds automatically when the provider fails and keeps the failed request idempotent", async () => {
    ctx.logs.length = 0;
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 5000);
    const rawBvn = "22345678901";
    const providerAdapter = makeSpyAdapter();
    providerAdapter.verifyBvn = vi
      .fn()
      .mockRejectedValue(new Error(`Upstream rejected ${rawBvn}`));
    const built = buildApp(ctx, { providerAdapter });
    const key = `refund-${Date.now()}`;

    const failed = await built.request
      .post("/api/services/bvn-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", key)
      .send({ inputs: { bvn: rawBvn } });

    expect(failed.status).toBe(502);
    expect(failed.body.success).toBe(false);
    expect(failed.body.error.code).toBe("PROVIDER_FAILED");
    expect(failed.body.refunded).toBe(true);
    expect(failed.body.refundReference).toMatch(/^REFUND-/);
    expect(failed.body.requestId).toBeTruthy();
    expect(failed.body.reference).toMatch(/^SRV-/);
    expect(JSON.stringify(failed.body)).not.toContain(rawBvn);

    const wallet = await ctx.db
      .collection("wallets")
      .findOne({ userId: user.user._id });
    expect(wallet.balanceKobo).toBe(500000);

    const transactions = await ctx.db
      .collection("transactions")
      .find({
        userId: user.user._id,
        reason: { $ne: "test_funding" },
      })
      .sort({ _id: 1 })
      .toArray();
    expect(transactions).toHaveLength(2);
    expect(transactions[0]).toMatchObject({ type: "debit", amountKobo: 150000 });
    expect(transactions[1]).toMatchObject({
      type: "credit",
      reason: "refund",
      amountKobo: 150000,
      balanceAfterKobo: 500000,
    });

    const request = await ctx.db
      .collection("service_requests")
      .findOne({ idempotencyKey: key });
    expect(request.status).toBe("refunded");
    expect(request.error.code).toBe("PROVIDER_FAILED");
    expect(request.reference).toBe(failed.body.reference);
    expect(request.refundTransactionId).toBeTruthy();
    expect(request.maskedInputs.bvn).toMatchObject({
      encrypted: true,
      masked: "22*******01",
      iv: expect.any(String),
      data: expect.any(String),
      authTag: expect.any(String),
    });
    expect(JSON.stringify(request)).not.toContain(rawBvn);

    const audits = await ctx.db
      .collection("audit_logs")
      .find({ actorId: user.user._id })
      .toArray();
    expect(audits.map((entry) => entry.action)).toContain("service.refunded");
    expect(ctx.logs.join("")).not.toContain(rawBvn);

    const replay = await built.request
      .post("/api/services/bvn-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", key)
      .send({ inputs: { bvn: rawBvn } });
    expect(replay.status).toBe(502);
    expect(replay.body.idempotentReplay).toBe(true);
    expect(replay.body.requestId).toBe(failed.body.requestId);
    expect(providerAdapter.verifyBvn).toHaveBeenCalledTimes(1);
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: user.user._id,
        reason: { $ne: "test_funding" },
      }),
    ).toBe(2);
    expect(
      (await ctx.db.collection("wallets").findOne({ userId: user.user._id })).balanceKobo,
    ).toBe(500000);
  });

  it("returns 403 for unlisted NIMC services without debiting or calling providers", async () => {
    ctx.logs.length = 0;
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 6000);
    const providerAdapter = makeSpyAdapter();
    const built = buildApp(ctx, {
      env: { ENABLED_NIMC_SERVICES: "" },
      providerAdapter,
    });
    const key = `nimc-off-${Date.now()}`;

    const denied = await built.request
      .post("/api/services/nimc-nin-validation")
      .set(user.authHeader)
      .set("Idempotency-Key", key)
      .send({ inputs: { nin: "12345678901" } });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("NIMC_LICENCE_REQUIRED");
    expect(denied.body.error.message).toMatch(/Requires NIMC licence/i);
    expect(providerAdapter.ninValidation).not.toHaveBeenCalled();
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: user.user._id,
        type: "debit",
      }),
    ).toBe(0);
    expect(
      await ctx.db.collection("service_requests").countDocuments({
        userId: user.user._id,
      }),
    ).toBe(0);
    expect(
      (await ctx.db.collection("wallets").findOne({ userId: user.user._id })).balanceKobo,
    ).toBe(600000);

    const list = await built.request.get("/api/services").set(user.authHeader);
    expect(list.status).toBe(200);
    const nimc = list.body.services.find((entry) => entry.id === "nimc-nin-validation");
    expect(nimc.enabled).toBe(false);
    expect(nimc.available).toBe(false);
  });

  it("keeps NIMC services pending for manual fulfilment when listed in ENABLED_NIMC_SERVICES", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 6000);
    const providerAdapter = makeSpyAdapter();
    const built = buildApp(ctx, {
      env: {
        ENABLED_NIMC_SERVICES:
          "nimc-nin-personalization,nimc-nin-validation,nimc-mod-validation,nimc-nin-phone-verification,nimc-ipe-clearance",
      },
      providerAdapter,
    });
    const key = `nimc-on-${Date.now()}`;

    const allowed = await built.request
      .post("/api/services/nimc-nin-validation")
      .set(user.authHeader)
      .set("Idempotency-Key", key)
      .send({ inputs: { nin: "12345678901" } });
    expect(allowed.status).toBe(200);
    expect(allowed.body.status).toBe("pending");
    expect(allowed.body.amount).toBe(1000);
    expect(allowed.body.reference).toBe(
      `SRV-${allowed.body.requestId.toUpperCase()}`,
    );
    expect(providerAdapter.ninValidation).not.toHaveBeenCalled();
    expect(totalAdapterCalls(providerAdapter)).toBe(0);
    expect(
      (await ctx.db.collection("wallets").findOne({ userId: user.user._id })).balanceKobo,
    ).toBe(500000);
    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ idempotencyKey: key });
    expect(stored.status).toBe("pending");
    expect(stored.reference).toBe(allowed.body.reference);
  });

  it("replaces Phone Number Verification with the licence-gated Verify NIN with Phone Number service", async () => {
    const service = defaultCatalogue.getServiceById(
      "nimc-nin-phone-verification",
    );
    expect(service).toMatchObject({
      name: "Verify NIN with Phone Number",
      category: "identity",
      subgroup: "NIN Verification",
      nimc: true,
      costPrice: 500,
      providerKey: "nimc.ninPhoneVerification",
      fulfilment: "manual",
      manual: true,
    });
    expect(service.inputs.map((field) => field.name)).toEqual(["nin", "phone"]);
    for (const oldId of [
      "phone-verification",
      "phone-verification-v2",
      "phone-verification-v3",
    ]) {
      expect(defaultCatalogue.getServiceById(oldId), oldId).toBeNull();
    }

    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 2000);
    const providerAdapter = makeSpyAdapter();
    const key = `nin-phone-${Date.now()}`;
    const inputs = { nin: "12345678901", phone: "08012345678" };

    const otherEnabled = buildApp(ctx, {
      env: { ENABLED_NIMC_SERVICES: "nimc-nin-validation" },
      providerAdapter,
    });
    const locked = await otherEnabled.request
      .post("/api/services/nimc-nin-phone-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", `${key}-locked`)
      .send({ inputs });
    expect(locked.status).toBe(403);
    expect(locked.body.error.code).toBe("NIMC_LICENCE_REQUIRED");

    const built = buildApp(ctx, {
      env: { ENABLED_NIMC_SERVICES: "nimc-nin-phone-verification" },
      providerAdapter,
    });
    const invalid = await built.request
      .post("/api/services/nimc-nin-phone-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", `${key}-invalid`)
      .send({ inputs: { nin: "12345", phone: "12345" } });
    expect(invalid.status).toBe(422);
    expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    expect(invalid.body.error.details.fields).toHaveProperty("nin");
    expect(invalid.body.error.details.fields).toHaveProperty("phone");

    expect(totalAdapterCalls(providerAdapter)).toBe(0);
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: user.user._id,
        type: "debit",
      }),
    ).toBe(0);

    const allowed = await built.request
      .post("/api/services/nimc-nin-phone-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", key)
      .send({ inputs });
    expect(allowed.status).toBe(200);
    expect(allowed.body).toMatchObject({
      status: "pending",
      serviceId: "nimc-nin-phone-verification",
      serviceName: "Verify NIN with Phone Number",
      amount: 500,
      currency: "NGN",
    });
    expect(JSON.stringify(allowed.body)).not.toContain(inputs.nin);
    expect(JSON.stringify(allowed.body)).not.toContain(inputs.phone);
    expect(totalAdapterCalls(providerAdapter)).toBe(0);
    expect(providerAdapter.verifyNinWithPhone).not.toHaveBeenCalled();

    const wallet = await ctx.db
      .collection("wallets")
      .findOne({ userId: user.user._id });
    expect(wallet.balanceKobo).toBe(150000);
    const debits = await ctx.db
      .collection("transactions")
      .find({ userId: user.user._id, type: "debit" })
      .toArray();
    expect(debits).toHaveLength(1);
    expect(debits[0]).toMatchObject({
      amountKobo: 50000,
      idempotencyKey: key,
      reason: "service_purchase",
    });

    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ idempotencyKey: key });
    expect(stored).toMatchObject({
      serviceId: "nimc-nin-phone-verification",
      serviceName: "Verify NIN with Phone Number",
      status: "pending",
      fulfilment: "manual",
      amount: 500,
    });
    expect(stored.maskedInputs.nin).toMatchObject({
      encrypted: true,
      masked: "12*******01",
      iv: expect.any(String),
      data: expect.any(String),
      authTag: expect.any(String),
    });
    expect(stored.maskedInputs.phone).toMatchObject({
      encrypted: true,
      masked: "08*******78",
      iv: expect.any(String),
      data: expect.any(String),
      authTag: expect.any(String),
    });
    expect(stored.sensitiveHashes.nin).toMatch(/^[a-f0-9]{64}$/);
    expect(stored.sensitiveHashes.phone).toMatch(/^[a-f0-9]{64}$/);
    expect(stored.inputs).toBeUndefined();
    expect(stored.result).toBeUndefined();
    expect(JSON.stringify(stored)).not.toContain(inputs.nin);
    expect(JSON.stringify(stored)).not.toContain(inputs.phone);
    expect(await dumpDatabase(ctx.db)).not.toContain(inputs.phone);
  });

  it("enforces catalogue role restrictions and disabled services", async () => {
    const customServices = defaultCatalogue.services.map((entry) => {
      if (entry.id === "waec-result-check") {
        return { ...entry, requiredRoles: ["admin"] };
      }
      if (entry.id === "data-services") {
        return { ...entry, enabled: false };
      }
      return entry;
    });
    const catalogue = {
      ...defaultCatalogue,
      services: customServices,
      getServiceById: (id) =>
        customServices.find((entry) => entry.id === id) || null,
    };
    const providerAdapter = makeSpyAdapter();
    const built = buildApp(ctx, { catalogue, providerAdapter });

    const user = await createAndLogin(ctx, ctx.request, { role: "user", emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 5000);
    const denied = await built.request
      .post("/api/services/waec-result-check")
      .set(user.authHeader)
      .set("Idempotency-Key", `role-denied-${Date.now()}`)
      .send({
        inputs: {
          examNumber: "0123456789",
          examYear: "2025",
          examType: "WASSCE",
        },
      });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("FORBIDDEN");
    expect(providerAdapter.checkResult).not.toHaveBeenCalled();
    expect(
      (await ctx.db.collection("wallets").findOne({ userId: user.user._id })).balanceKobo,
    ).toBe(500000);

    const admin = await createAndLogin(ctx, ctx.request, { role: "admin", emailVerified: true });
    await fundWalletDirect(ctx, admin.user._id, 5000);
    const allowed = await built.request
      .post("/api/services/waec-result-check")
      .set(admin.authHeader)
      .set("Idempotency-Key", `role-allowed-${Date.now()}`)
      .send({
        inputs: {
          examNumber: "0123456789",
          examYear: "2025",
          examType: "WASSCE",
        },
      });
    expect(allowed.status).toBe(200);
    expect(allowed.body.status).toBe("pending");
    expect(providerAdapter.checkResult).not.toHaveBeenCalled();

    const disabled = await built.request
      .post("/api/services/data-services")
      .set(admin.authHeader)
      .set("Idempotency-Key", `disabled-${Date.now()}`)
      .send({
        inputs: { phone: "08012345678", network: "MTN", bundle: "1GB" },
      });
    expect(disabled.status).toBe(403);
    expect(disabled.body.error.code).toBe("SERVICE_DISABLED");
  });

  it("keeps every non-allowlisted catalogue service manual/pending with one debit and no adapter call, and only allowlisted services call the adapter", async () => {
    const user = await createAndLogin(ctx, ctx.request, { role: "admin", emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 300000);
    const providerAdapter = makeSpyAdapter();
    const built = buildApp(ctx, {
      env: {
        ENABLED_NIMC_SERVICES:
          "nimc-nin-personalization,nimc-nin-validation,nimc-mod-validation,nimc-nin-phone-verification,nimc-ipe-clearance",
      },
      providerAdapter,
    });

    for (const service of defaultCatalogue.services) {
      if (!STOCK_SERVICE_IDS.includes(service.id)) continue;
      await seedStockItem({
        serviceId: service.id,
        pin: `PIN-${service.id}-${Date.now()}`,
        ...(service.id.startsWith("waec-")
          ? { serial: `SERIAL-${service.id}-${Date.now()}` }
          : {}),
      });
    }

    for (const service of defaultCatalogue.services) {
      const key = `catalogue-split-${service.id}-${Date.now()}`;
      const isAuto = AUTO_SERVICE_IDS.includes(service.id);
      const isStock = STOCK_SERVICE_IDS.includes(service.id);
      const callsBefore = totalAdapterCalls(providerAdapter);
      const response = await built.request
        .post(`/api/services/${service.id}`)
        .set(user.authHeader)
        .set("Idempotency-Key", key)
        .send({ inputs: buildValidInputs(service) });

      if (!service.requestable) {
        expect(response.status, service.id).toBe(400);
        expect(response.body.error.code, service.id).toBe(
          "SERVICE_NOT_REQUESTABLE",
        );
        expect(totalAdapterCalls(providerAdapter), service.id).toBe(
          callsBefore,
        );
        expect(
          await ctx.db
            .collection("transactions")
            .countDocuments({ idempotencyKey: key, type: "debit" }),
          service.id,
        ).toBe(0);
        continue;
      }

      if (!service.enabled) {
        expect(response.status, service.id).toBe(403);
        expect(response.body.error.code, service.id).toBe("SERVICE_DISABLED");
        expect(totalAdapterCalls(providerAdapter), service.id).toBe(
          callsBefore,
        );
        expect(
          await ctx.db
            .collection("transactions")
            .countDocuments({ idempotencyKey: key, type: "debit" }),
          service.id,
        ).toBe(0);
        continue;
      }

      const expectedStatus = isAuto || isStock ? "completed" : "pending";
      expect(response.status, service.id).toBe(200);
      expect(response.body.status, service.id).toBe(expectedStatus);

      const stored = await ctx.db
        .collection("service_requests")
        .findOne({ idempotencyKey: key });
      expect(stored, service.id).toBeTruthy();
      expect(stored.status, service.id).toBe(expectedStatus);
      expect(stored.fulfilment, service.id).toBe(
        isAuto ? "auto" : isStock ? "stock" : "manual",
      );
      expect(stored.reference, service.id).toBe(
        `SRV-${stored._id.toHexString().toUpperCase()}`,
      );
      expect(response.body.reference, service.id).toBe(stored.reference);

      const debits = await ctx.db
        .collection("transactions")
        .find({ idempotencyKey: key, type: "debit" })
        .toArray();
      expect(debits, service.id).toHaveLength(1);

      const callsAfter = totalAdapterCalls(providerAdapter);
      if (isAuto) {
        expect(callsAfter, service.id).toBeGreaterThan(callsBefore);
      } else {
        expect(callsAfter, service.id).toBe(callsBefore);
        if (isStock) {
          expect(response.body.result, service.id).toMatchObject({
            type: "pin",
            title: "PIN ready",
            pin: expect.any(String),
          });
          expect(stored.result.pin.encrypted, service.id).toBe(true);
        } else {
          expect(stored.result, service.id).toBeUndefined();
          expect(response.body.result, service.id).toBeNull();
          expect(response.body.message, service.id).toBe(
            "Request submitted and awaiting staff/admin fulfilment.",
          );
        }
      }
    }
  });

  it("rejects disabled coming-soon verification services with 403 and no debit", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 20000);
    const providerAdapter = makeSpyAdapter();
    const built = buildApp(ctx, { providerAdapter });

    const disabledIds = [
      "nin-verification-v2",
      "nin-verification-v3",
      "bvn-retrieval-by-phone",
    ];

    const list = await built.request.get("/api/services").set(user.authHeader);
    expect(list.status).toBe(200);

    for (const serviceId of disabledIds) {
      const entry = list.body.services.find((s) => s.id === serviceId);
      expect(entry, serviceId).toMatchObject({
        enabled: false,
        available: false,
        badge: "Coming soon",
      });
      expect(entry.subgroup, serviceId).toBeTruthy();

      const service = defaultCatalogue.getServiceById(serviceId);
      const res = await built.request
        .post(`/api/services/${serviceId}`)
        .set(user.authHeader)
        .set("Idempotency-Key", `disabled-ver-${serviceId}-${Date.now()}`)
        .send({ inputs: buildValidInputs(service) });

      expect(res.status, serviceId).toBe(403);
      expect(res.body.error.code, serviceId).toBe("SERVICE_DISABLED");
    }

    expect(totalAdapterCalls(providerAdapter)).toBe(0);
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: user.user._id,
        type: "debit",
      }),
    ).toBe(0);
    expect(
      await ctx.db.collection("service_requests").countDocuments({
        userId: user.user._id,
      }),
    ).toBe(0);
    expect(
      (await ctx.db.collection("wallets").findOne({ userId: user.user._id }))
        .balanceKobo,
    ).toBe(2000000);
  });

  it("keeps client and server catalogues aligned on ids, subgroups, metadata and manual/auto split", () => {
    expect([...AUTO_SERVICE_IDS].sort()).toEqual([
      "bvn-verification",
      "nin-verification",
      "nin-verification-v2",
      "nin-verification-v3",
    ]);
    expect([...CLIENT_AUTO_SERVICE_IDS].sort()).toEqual(
      [...AUTO_SERVICE_IDS].sort(),
    );
    expect([...STOCK_SERVICE_IDS].sort()).toEqual([
      "neco-everify-pin",
      "neco-token",
      "waec-checker-pin",
      "waec-verification-pin",
    ]);
    expect([...CLIENT_STOCK_SERVICE_IDS].sort()).toEqual(
      [...STOCK_SERVICE_IDS].sort(),
    );

    const serverIds = defaultCatalogue.services.map((service) => service.id).sort();
    const clientIds = clientCatalogueServices.map((service) => service.id).sort();
    expect(clientIds).toEqual(serverIds);

    for (const serverService of defaultCatalogue.services) {
      const clientService = clientCatalogueServices.find(
        (service) => service.id === serverService.id,
      );
      expect(clientService, serverService.id).toBeTruthy();
      expect(clientService.name, serverService.id).toBe(serverService.name);
      expect(clientService.category, serverService.id).toBe(serverService.category);
      expect(clientService.subgroup || null, serverService.id).toBe(
        serverService.subgroup || null,
      );
      expect(clientService.costPrice, serverService.id).toBe(serverService.costPrice);
      expect(clientService.providerKey, serverService.id).toBe(
        serverService.providerKey,
      );
      expect(clientService.enabled, serverService.id).toBe(serverService.enabled);
      if (serverService.badge) {
        expect(clientService.badge, serverService.id).toBe(serverService.badge);
      }
      const expected = AUTO_SERVICE_IDS.includes(serverService.id)
        ? "auto"
        : STOCK_SERVICE_IDS.includes(serverService.id)
          ? "stock"
          : "manual";
      expect(serverService.fulfilment, serverService.id).toBe(expected);
      expect(clientService.fulfilment, serverService.id).toBe(expected);
      expect(serverService.manual, serverService.id).toBe(expected === "manual");
      expect(clientService.manual, serverService.id).toBe(
        expected === "manual",
      );
    }
  });

  it("validates every requested service schema and keeps both catalogues aligned", () => {
    const expectedInputNames = {
      "waec-checker-pin": [],
      "waec-result-check": ["examNumber", "examYear", "examType"],
      "waec-verification-pin": [],
      "waec-verification": ["examNumber", "examYear", "examType"],
      "neco-token": [],
      "neco-result-check": ["regNumber", "examYear", "examType"],
      "neco-everify-pin": [],
      "nbais-result-check": ["examNumber", "examYear"],
      "jamb-original-result": ["regNumber", "phone", "email"],
      "jamb-olevel-upload": ["regNumber", "phone", "verificationCode"],
      "nysc-services": ["serviceType", "identifier", "email"],
    };

    for (const serviceId of REQUESTED_SERVICE_IDS) {
      const serverService = defaultCatalogue.services.find(
        (service) => service.id === serviceId,
      );
      const clientService = clientCatalogueServices.find(
        (service) => service.id === serviceId,
      );
      expect(serverService, serviceId).toBeTruthy();
      expect(clientService, serviceId).toBeTruthy();

      const contract = (service) => ({
        category: service.category,
        name: service.name,
        description: service.description,
        costPrice: service.costPrice,
        turnaroundText: service.turnaroundText,
        sidebarGroup: service.sidebarGroup,
        inputs: service.inputs.map((field) => ({
          name: field.name,
          label: field.label,
          type: field.type || "text",
          validation: field.validation,
          options: field.options || [],
          sensitive: Boolean(
            field.sensitive ||
              field.type === "password" ||
              field.validation === "password" ||
              /password/i.test(field.name),
          ),
          required: field.required !== false,
          requiredGroup: field.requiredGroup || null,
        })),
        adminChecklist: service.adminChecklist,
        failureReasons: service.failureReasons,
      });
      expect(contract(clientService), serviceId).toEqual(
        contract(serverService),
      );
      expect(serverService.fulfilment, serviceId).toBe(
        STOCK_SERVICE_IDS.includes(serviceId) ? "stock" : "manual",
      );
      expect(serverService.sidebarGroup, serviceId).toMatch(/^(Buy PIN|We do it)$/);
      expect(serverService.adminChecklist.length, serviceId).toBeGreaterThanOrEqual(3);
      expect(serverService.adminChecklist.length, serviceId).toBeLessThanOrEqual(6);
      expect(serverService.failureReasons.length, serviceId).toBeGreaterThan(0);

      if (expectedInputNames[serviceId]) {
        expect(
          serverService.inputs.map((field) => field.name),
          serviceId,
        ).toEqual(expectedInputNames[serviceId]);
      }

      const valid = validateServiceInputs(
        serverService.inputs,
        buildValidInputs(serverService),
      );
      expect(valid.errors, serviceId).toEqual({});

      const invalid = validateServiceInputs(
        serverService.inputs,
        buildInvalidInputs(serverService),
      );
      if (serverService.inputs.length === 0) {
        expect(invalid.errors, serviceId).toEqual({});
      } else {
        expect(Object.keys(invalid.errors).length, serviceId).toBeGreaterThan(0);
      }
    }

    for (const serviceId of ["waec-result-check", "waec-verification"]) {
      const service = defaultCatalogue.services.find(
        (entry) => entry.id === serviceId,
      );
      expect(
        service.inputs.find((field) => field.name === "examNumber").validation,
        serviceId,
      ).toBe("examNumber10");
    }
  });

  it("derives and backfills references for legacy requests that have none", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const legacyRequest = makeServiceRequestDoc({
      userId: user.user._id,
      reference: null,
      status: "pending",
    });
    await ctx.db.collection("service_requests").insertOne(legacyRequest);
    const expectedReference = `SRV-${legacyRequest._id.toHexString().toUpperCase()}`;

    const beforeBackfill = await ctx.request
      .get("/api/services/nin-verification/requests")
      .set(user.authHeader);
    expect(beforeBackfill.status).toBe(200);
    expect(beforeBackfill.body.requests[0].reference).toBe(expectedReference);

    const firstBackfill = await backfillServiceRequestReferences(ctx.db);
    expect(firstBackfill).toBeGreaterThanOrEqual(1);
    const updated = await ctx.db
      .collection("service_requests")
      .findOne({ _id: legacyRequest._id });
    expect(updated.reference).toBe(expectedReference);

    const secondBackfill = await backfillServiceRequestReferences(ctx.db);
    expect(secondBackfill).toBe(0);

    const search = await ctx.request
      .get(
        `/api/services/nin-verification/requests?search=${encodeURIComponent(expectedReference)}`,
      )
      .set(user.authHeader);
    expect(search.status).toBe(200);
    expect(search.body.requests).toHaveLength(1);
    expect(search.body.requests[0].reference).toBe(expectedReference);
  });
});
