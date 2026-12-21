import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { signMonnifyWebhookPayload } from "../src/services/webhookService.js";
import { buildApp, createAndLogin, createTestContext } from "./helpers.js";

const MONNIFY_SECRET = "test-monnify-webhook-secret";
const MONNIFY_API_KEY = "test-monnify-api-key";
const MONNIFY_CONTRACT_CODE = "test-monnify-contract";

let ctx;

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.cleanup();
}, 60000);

afterEach(() => {
  vi.unstubAllGlobals();
});

const jsonResponse = (status, data) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
});

const createProviderFetch = ({
  verification = {},
  beforeVerify,
  verifyStatus = 200,
} = {}) =>
  vi.fn(async (url) => {
    const parsedUrl = new URL(url);
    if (parsedUrl.pathname === "/api/v1/auth/login") {
      return jsonResponse(200, {
        requestSuccessful: true,
        responseBody: { accessToken: "test-provider-token", expiresIn: 3600 },
      });
    }

    if (
      parsedUrl.pathname === "/api/v2/merchant/transactions/query"
    ) {
      await beforeVerify?.();
      const transactionReference =
        parsedUrl.searchParams.get("transactionReference");
      return jsonResponse(verifyStatus, {
        requestSuccessful: verifyStatus < 300,
        responseBody: {
          transactionReference,
          paymentStatus: "PAID",
          currencyCode: "NGN",
          amountPaid: 5000,
          ...verification,
        },
      });
    }

    throw new Error("Unexpected Monnify endpoint.");
  });

const buildWebhookApp = (fetchImpl, fundingFee = 100) => {
  vi.stubGlobal("fetch", fetchImpl);
  return buildApp(ctx, {
    env: {
      MONNIFY_API_KEY,
      MONNIFY_SECRET_KEY: MONNIFY_SECRET,
      MONNIFY_CONTRACT_CODE,
      FUNDING_FEE_NAIRA: String(fundingFee),
    },
  });
};

const createEvent = ({
  accountReference,
  accountNumber,
  transactionReference = `MNFY|TEST|${Date.now()}|${Math.random()}`,
  eventData = {},
} = {}) => ({
  eventType: "SUCCESSFUL_TRANSACTION",
  eventData: {
    product: {
      type: "RESERVED_ACCOUNT",
      reference: accountReference,
    },
    transactionReference,
    paymentStatus: "PAID",
    currency: "NGN",
    amountPaid: 1,
    destinationAccountInformation: { accountNumber },
    ...eventData,
  },
});

const sendWebhook = (request, payload, signatureOverride) => {
  const rawBody = JSON.stringify(payload);
  const signature =
    signatureOverride ?? signMonnifyWebhookPayload(rawBody, MONNIFY_SECRET);
  return request
    .post("/api/webhooks/monnify")
    .set("Content-Type", "application/json")
    .set("monnify-signature", signature)
    .send(rawBody);
};

const createAccountForUser = async (user, accountReference) => {
  await ctx.db.collection("wallet_accounts").insertOne({
    userId: user.user._id,
    accountReference,
    accounts: [{ accountNumber: "6000001111", bankName: "Test Bank" }],
    status: "ACTIVE",
    createdAt: new Date(),
  });
  return "6000001111";
};

describe("Monnify wallet funding webhook", () => {
  it("verifies the raw-body signature, verifies the payment, and credits the net amount once", async () => {
    const fetchImpl = createProviderFetch();
    const { request } = buildWebhookApp(fetchImpl, 100);
    const user = await createAndLogin(ctx, request);
    const accountReference = `reserved-${Date.now()}`;
    const accountNumber = await createAccountForUser(user, accountReference);
    const event = createEvent({ accountReference, accountNumber });

    const first = await sendWebhook(request, event);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      success: true,
      received: true,
      duplicate: false,
      balance: 4900,
      creditedAmount: 4900,
      fee: 100,
    });
    expect(first.body.transactionId).toBeTruthy();

    const wallet = await ctx.db
      .collection("wallets")
      .findOne({ userId: user.user._id });
    expect(wallet.balance).toBe(4900);

    const [transaction] = await ctx.db
      .collection("transactions")
      .find({ userId: user.user._id })
      .toArray();
    expect(transaction).toMatchObject({
      type: "credit",
      reason: "wallet_funding",
      amount: 4900,
      grossAmount: 5000,
      fee: 100,
      balanceBefore: 0,
      balanceAfter: 4900,
      idempotencyKey: `monnify:${event.eventData.transactionReference}`,
      reference: event.eventData.transactionReference,
    });

    const ledgerResponse = await request
      .get("/api/wallet/transactions")
      .set(user.authHeader);
    expect(ledgerResponse.status).toBe(200);
    expect(ledgerResponse.body.transactions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reference: event.eventData.transactionReference,
          amount: 4900,
          grossAmount: 5000,
          fee: 100,
        }),
      ]),
    );

    const notification = await ctx.db.collection("notifications").findOne({
      userId: user.user._id,
      type: "wallet_funded",
    });
    expect(notification.body).toContain("NGN 5000");
    expect(notification.body).toContain("NGN 100");

    const auditCount = await ctx.db.collection("audit_logs").countDocuments({
      action: "wallet.credited",
      "metadata.transactionReference": event.eventData.transactionReference,
    });
    expect(auditCount).toBe(1);

    const replay = await sendWebhook(request, event);
    expect(replay.status).toBe(200);
    expect(replay.body.duplicate).toBe(true);
    expect(
      await ctx.db.collection("wallets").findOne({ userId: user.user._id }),
    ).toMatchObject({ balance: 4900 });
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: user.user._id,
      }),
    ).toBe(1);
    expect(
      await ctx.db.collection("notifications").countDocuments({
        userId: user.user._id,
        type: "wallet_funded",
      }),
    ).toBe(1);

    const verificationCalls = fetchImpl.mock.calls.filter(([url]) =>
      url.includes("/api/v2/merchant/transactions/query"),
    );
    expect(verificationCalls).toHaveLength(1);
  });

  it("credits only once for parallel deliveries of the same transaction", async () => {
    let verificationCount = 0;
    let releaseVerifications;
    const verificationBarrier = new Promise((resolve) => {
      releaseVerifications = resolve;
    });
    const fetchImpl = createProviderFetch({
      beforeVerify: async () => {
        verificationCount += 1;
        if (verificationCount === 2) releaseVerifications();
        await verificationBarrier;
      },
    });
    const { request } = buildWebhookApp(fetchImpl);
    const user = await createAndLogin(ctx, request);
    const accountReference = `parallel-${Date.now()}`;
    const accountNumber = await createAccountForUser(user, accountReference);
    const event = createEvent({ accountReference, accountNumber });

    const [first, second] = await Promise.all([
      sendWebhook(request, event),
      sendWebhook(request, event),
    ]);

    expect([first.status, second.status]).toEqual([200, 200]);
    expect([first.body.duplicate, second.body.duplicate].sort()).toEqual([
      false,
      true,
    ]);
    expect(
      await ctx.db.collection("wallets").findOne({ userId: user.user._id }),
    ).toMatchObject({ balance: 4900 });
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: user.user._id,
      }),
    ).toBe(1);
    expect(
      await ctx.db.collection("monnify_transactions").countDocuments({
        transactionReference: event.eventData.transactionReference,
      }),
    ).toBe(1);
    expect(
      await ctx.db.collection("notifications").countDocuments({
        userId: user.user._id,
        type: "wallet_funded",
      }),
    ).toBe(1);
  });

  it("rejects missing, invalid, and mismatched raw-body signatures", async () => {
    const fetchImpl = createProviderFetch();
    const { request } = buildWebhookApp(fetchImpl);
    const user = await createAndLogin(ctx, request);
    const accountReference = `signature-${Date.now()}`;
    const accountNumber = await createAccountForUser(user, accountReference);
    const event = createEvent({ accountReference, accountNumber });
    const rawBody = JSON.stringify(event);
    const signature = signMonnifyWebhookPayload(rawBody, MONNIFY_SECRET);

    const missing = await request
      .post("/api/webhooks/monnify")
      .set("Content-Type", "application/json")
      .send(rawBody);
    expect(missing.status).toBe(401);

    const invalid = await sendWebhook(request, event, "deadbeef");
    expect(invalid.status).toBe(401);

    const tampered = await request
      .post("/api/webhooks/monnify")
      .set("Content-Type", "application/json")
      .set("monnify-signature", signature)
      .send(rawBody.replace('"amountPaid":1', '"amountPaid":2'));
    expect(tampered.status).toBe(401);

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: user.user._id,
      }),
    ).toBe(0);
  });

  it("does not credit unpaid verification results and records a safe review entry", async () => {
    const fetchImpl = createProviderFetch({
      verification: { paymentStatus: "PENDING" },
    });
    const { request } = buildWebhookApp(fetchImpl);
    const user = await createAndLogin(ctx, request);
    const accountReference = `unpaid-${Date.now()}`;
    const accountNumber = await createAccountForUser(user, accountReference);
    const event = createEvent({ accountReference, accountNumber });

    const response = await sendWebhook(request, event);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      reviewRequired: true,
      reason: "TRANSACTION_NOT_PAID",
    });
    expect(
      await ctx.db.collection("wallets").findOne({ userId: user.user._id }),
    ).toMatchObject({ balance: 0 });
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: user.user._id,
      }),
    ).toBe(0);
    expect(
      await ctx.db.collection("audit_logs").findOne({
        action: "wallet.funding.review_required",
        "metadata.transactionReference": event.eventData.transactionReference,
      }),
    ).toMatchObject({
      metadata: {
        reason: "TRANSACTION_NOT_PAID",
        accountReference,
      },
    });
  });

  it("records unknown reserved-account references for admin review without verifying or crediting", async () => {
    const fetchImpl = createProviderFetch();
    const { request } = buildWebhookApp(fetchImpl);
    const event = createEvent({
      accountReference: `unknown-${Date.now()}`,
      accountNumber: "6000001111",
    });

    const response = await sendWebhook(request, event);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      reviewRequired: true,
      reason: "UNKNOWN_RESERVED_ACCOUNT",
    });
    expect(fetchImpl).not.toHaveBeenCalled();

    const review = await ctx.db.collection("audit_logs").findOne({
      action: "wallet.funding.review_required",
      "metadata.transactionReference": event.eventData.transactionReference,
    });
    expect(review.metadata).toEqual(
      expect.objectContaining({
        provider: "monnify",
        reason: "UNKNOWN_RESERVED_ACCOUNT",
      }),
    );
    expect(review.metadata).not.toHaveProperty("customer");
    expect(review.metadata).not.toHaveProperty("accountNumber");
  });

  it("returns an error and does not mark a transaction when provider verification fails", async () => {
    const fetchImpl = createProviderFetch({ verifyStatus: 503 });
    const { request } = buildWebhookApp(fetchImpl);
    const user = await createAndLogin(ctx, request);
    const accountReference = `retry-${Date.now()}`;
    const accountNumber = await createAccountForUser(user, accountReference);
    const event = createEvent({ accountReference, accountNumber });

    const response = await sendWebhook(request, event);
    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("MONNIFY_REQUEST_FAILED");
    expect(
      await ctx.db.collection("monnify_transactions").countDocuments({
        transactionReference: event.eventData.transactionReference,
      }),
    ).toBe(0);
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: user.user._id,
      }),
    ).toBe(0);
  });

  it("records a destination-account mismatch without crediting", async () => {
    const fetchImpl = createProviderFetch();
    const { request } = buildWebhookApp(fetchImpl);
    const user = await createAndLogin(ctx, request);
    const accountReference = `destination-${Date.now()}`;
    await createAccountForUser(user, accountReference);
    const event = createEvent({
      accountReference,
      accountNumber: "6999999999",
    });

    const response = await sendWebhook(request, event);
    expect(response.status).toBe(200);
    expect(response.body.reason).toBe("DESTINATION_ACCOUNT_MISMATCH");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: user.user._id,
      }),
    ).toBe(0);
  });
});
