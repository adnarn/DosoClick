import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { creditVerifiedMonnifyTransaction } from "../src/services/monnifyPayments.js";
import { buildApp, createAndLogin, createTestContext } from "./helpers.js";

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

const makePage = (transactions, page = 0) => ({
  content: transactions,
  totalPages: transactions.length ? 1 : 0,
  totalElements: transactions.length,
  number: page,
  size: 25,
  numberOfElements: transactions.length,
  first: page === 0,
  last: true,
  empty: transactions.length === 0,
});

const providerFetch = ({ listed = [], verified = {}, pageOverride } = {}) =>
  vi.fn(async (url) => {
    const parsedUrl = new URL(url);
    if (parsedUrl.pathname === "/api/v1/auth/login") {
      return jsonResponse(200, {
        requestSuccessful: true,
        responseBody: { accessToken: "sync-test-token", expiresIn: 3600 },
      });
    }
    if (
      parsedUrl.pathname ===
      "/api/v1/bank-transfer/reserved-accounts/transactions"
    ) {
      const pageNumber = Number(parsedUrl.searchParams.get("page"));
      const pageSize = 25;
      const pageContent = listed
        .slice(pageNumber * pageSize, (pageNumber + 1) * pageSize)
        .map((transaction) => ({
          paymentStatus: "PAID",
          currencyCode: "NGN",
          amountPaid: 5000,
          ...transaction,
        }));
      return jsonResponse(200, {
        requestSuccessful: true,
        responseBody:
          pageOverride ||
          {
            ...makePage(pageContent, pageNumber),
            totalPages: Math.ceil(listed.length / pageSize),
            totalElements: listed.length,
            last: pageNumber >= Math.ceil(listed.length / pageSize) - 1,
          },
      });
    }
    if (parsedUrl.pathname === "/api/v2/merchant/transactions/query") {
      const transactionReference =
        parsedUrl.searchParams.get("transactionReference");
      const responseBody = {
        transactionReference,
        paymentStatus: "PAID",
        currency: "NGN",
        amountPaid: "5000.00",
      };
      for (const [field, value] of Object.entries(
        verified[transactionReference] ?? {},
      )) {
        if (value === undefined) delete responseBody[field];
        else responseBody[field] = value;
      }
      return jsonResponse(200, {
        requestSuccessful: true,
        responseBody,
      });
    }
    throw new Error("Unexpected Monnify endpoint.");
  });

const buildSyncApp = (fetchImpl, fundingFee = 100) => {
  vi.stubGlobal("fetch", fetchImpl);
  return buildApp(ctx, {
    env: {
      MONNIFY_API_KEY: "sync-test-key",
      MONNIFY_SECRET_KEY: "sync-test-secret",
      MONNIFY_CONTRACT_CODE: "sync-test-contract",
      FUNDING_FEE_NAIRA: String(fundingFee),
    },
  });
};

const createStoredAccount = async (user, accountReference) => {
  const account = {
    userId: user.user._id,
    accountReference,
    accounts: [{ accountNumber: "6000001111", bankName: "Test Bank" }],
    status: "ACTIVE",
    createdAt: new Date(),
  };
  await ctx.db.collection("wallet_accounts").insertOne(account);
  return account;
};

const makeListedTransaction = (transactionReference, extra = {}) => ({
  transactionReference,
  ...extra,
});

describe("reserved-account payment sync", () => {
  it("does not re-credit already processed payments and ignores unpaid verification", async () => {
    const existingReference = `MNFY-EXISTING-${Date.now()}`;
    const unpaidReference = `MNFY-UNPAID-${Date.now()}`;
    const fetchImpl = providerFetch({
      listed: [
        makeListedTransaction(existingReference),
        makeListedTransaction(unpaidReference, {
          paymentStatus: "PENDING",
        }),
      ],
      verified: {
        [unpaidReference]: { paymentStatus: "PENDING" },
      },
    });
    const built = buildSyncApp(fetchImpl);
    const owner = await createAndLogin(ctx, built.request);
    const account = await createStoredAccount(
      owner,
      `reserved-account-${Date.now()}`,
    );

    await creditVerifiedMonnifyTransaction({
      db: ctx.db,
      client: ctx.client,
      account,
      transactionReference: existingReference,
      grossAmountKobo: 500000,
      feeKobo: 10000,
      source: "webhook",
    });

    const response = await built.request
      .post("/api/wallet/sync")
      .set(owner.authHeader)
      .send();

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      checked: 2,
      credited: 0,
      alreadyCredited: 1,
      ignored: 1,
      flagged: 0,
      wallet: { balance: 4900 },
    });
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: owner.user._id,
        reason: "wallet_funding",
      }),
    ).toBe(1);
    expect(
      await ctx.db.collection("notifications").countDocuments({
        userId: owner.user._id,
        type: "wallet_funded",
      }),
    ).toBe(1);
    const listCall = fetchImpl.mock.calls.find(([url]) =>
      url.includes("/reserved-accounts/transactions"),
    );
    expect(new URL(listCall[0]).searchParams.get("accountReference")).toBe(
      account.accountReference,
    );
    const limited = await built.request
      .post("/api/wallet/sync")
      .set(owner.authHeader)
      .send();
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe("WALLET_SYNC_RATE_LIMITED");
  });

  it("uses only the owner's stored account reference and flags a transaction naming another account", async () => {
    const transactionReference = `MNFY-MISMATCH-${Date.now()}`;
    const storedReference = `stored-account-${Date.now()}`;
    const otherReference = `other-account-${Date.now()}`;
    const fetchImpl = providerFetch({
      listed: [
        makeListedTransaction(transactionReference, {
          accountReference: otherReference,
        }),
      ],
      verified: {
        [transactionReference]: { accountReference: otherReference },
      },
    });
    const built = buildSyncApp(fetchImpl);
    const owner = await createAndLogin(ctx, built.request);
    const account = await createStoredAccount(owner, storedReference);
    const other = await createAndLogin(ctx, built.request);
    await createStoredAccount(other, otherReference);

    const response = await built.request
      .post("/api/wallet/sync")
      .set(owner.authHeader)
      .send({ accountReference: otherReference });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ credited: 0, flagged: 1 });
    const listCall = fetchImpl.mock.calls.find(([url]) =>
      url.includes("/reserved-accounts/transactions"),
    );
    expect(new URL(listCall[0]).searchParams.get("accountReference")).toBe(
      account.accountReference,
    );
    expect(
      await ctx.db.collection("wallets").findOne({ userId: other.user._id }),
    ).toMatchObject({ balanceKobo: 0 });
    expect(
      await ctx.db.collection("monnify_transactions").findOne({
        transactionReference,
      }),
    ).toBeNull();
    expect(
      await ctx.db.collection("audit_logs").findOne({
        action: "wallet.funding.review_required",
        "metadata.transactionReference": transactionReference,
      }),
    ).toMatchObject({
      metadata: {
        reason: "SYNC_ACCOUNT_REFERENCE_MISMATCH",
        accountReference: storedReference,
        observedAccountReference: otherReference,
      },
    });
  });

  it("allows an admin to sync a target user's stored account", async () => {
    const transactionReference = `MNFY-ADMIN-SYNC-${Date.now()}`;
    const accountReference = `stored-admin-sync-${Date.now()}`;
    const fetchImpl = providerFetch({
      listed: [makeListedTransaction(transactionReference)],
    });
    const built = buildSyncApp(fetchImpl);
    const target = await createAndLogin(ctx, built.request);
    const admin = await createAndLogin(ctx, built.request, { role: "admin" });
    await createStoredAccount(target, accountReference);

    const response = await built.request
      .post(`/api/admin/users/${target.user.id}/sync-payments`)
      .set(admin.authHeader)
      .send({ accountReference: "request-controlled-reference" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      checked: 1,
      credited: 1,
      alreadyCredited: 0,
      wallet: { balance: 4900 },
    });
    const listCall = fetchImpl.mock.calls.find(([url]) =>
      url.includes("/reserved-accounts/transactions"),
    );
    expect(new URL(listCall[0]).searchParams.get("accountReference")).toBe(
      accountReference,
    );
    expect(
      await ctx.db.collection("wallets").findOne({ userId: target.user._id }),
    ).toMatchObject({ balanceKobo: 490000 });
  });

  it("verifies every item across zero-based pages", async () => {
    const listed = Array.from({ length: 26 }, (_, index) =>
      makeListedTransaction(`MNFY-PAGED-${Date.now()}-${index}`),
    );
    const verified = Object.fromEntries(
      listed.map(({ transactionReference }) => [
        transactionReference,
        { paymentStatus: "PENDING" },
      ]),
    );
    const fetchImpl = providerFetch({ listed, verified });
    const built = buildSyncApp(fetchImpl);
    const owner = await createAndLogin(ctx, built.request);
    await createStoredAccount(owner, `paged-account-${Date.now()}`);

    const response = await built.request
      .post("/api/wallet/sync")
      .set(owner.authHeader)
      .send();

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ checked: 26, ignored: 26, credited: 0 });
    const pageCalls = fetchImpl.mock.calls
      .map(([url]) => new URL(url))
      .filter((url) =>
        url.pathname.endsWith("/reserved-accounts/transactions"),
      );
    expect(pageCalls.map((url) => url.searchParams.get("page"))).toEqual([
      "0",
      "1",
    ]);
    expect(
      fetchImpl.mock.calls.filter(([url]) =>
        url.includes("/api/v2/merchant/transactions/query"),
      ),
    ).toHaveLength(26);
  });

  it("refuses malformed provider pages without crediting and requires admin for user sync", async () => {
    const transactionReference = `MNFY-MALFORMED-${Date.now()}`;
    const malformedFetch = providerFetch({
      listed: [makeListedTransaction(transactionReference)],
      pageOverride: {
        content: [makeListedTransaction(transactionReference)],
        totalPages: 1,
        totalElements: 2,
        number: 0,
        size: 25,
        numberOfElements: 1,
        first: true,
        last: true,
        empty: false,
      },
    });
    const built = buildSyncApp(malformedFetch);
    const owner = await createAndLogin(ctx, built.request);
    await createStoredAccount(owner, `malformed-account-${Date.now()}`);
    const nonAdmin = await createAndLogin(ctx, built.request);

    const forbiddenResponse = await built.request
      .post(`/api/admin/users/${owner.user.id}/sync-payments`)
      .set(nonAdmin.authHeader)
      .send();
    expect(forbiddenResponse.status).toBe(403);

    const malformedResponse = await built.request
      .post("/api/wallet/sync")
      .set(owner.authHeader)
      .send();
    expect(malformedResponse.status).toBe(502);
    expect(malformedResponse.body.error.message).toBe("Payment sync unavailable.");
    expect(malformedResponse.body.error.details).toEqual({
      reason: "SYNC_RESPONSE_SHAPE_INVALID",
    });
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: owner.user._id,
        reason: "wallet_funding",
      }),
    ).toBe(0);
  });

  it("reports only invalid field names for malformed verification responses", async () => {
    const transactionReference = `MNFY-INVALID-VERIFY-${Date.now()}`;
    const fetchImpl = providerFetch({
      listed: [makeListedTransaction(transactionReference)],
      verified: {
        [transactionReference]: { amountPaid: "abc" },
      },
    });
    const built = buildSyncApp(fetchImpl);
    const owner = await createAndLogin(ctx, built.request);
    await createStoredAccount(owner, `invalid-verify-${Date.now()}`);

    const response = await built.request
      .post("/api/wallet/sync")
      .set(owner.authHeader)
      .send();

    expect(response.status).toBe(502);
    expect(response.body.error.details).toEqual({
      reason: "SYNC_VERIFICATION_SHAPE_INVALID",
      fields: ["amountPaid"],
      fieldTypes: { amountPaid: "string_length_3" },
    });
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: owner.user._id,
        reason: "wallet_funding",
      }),
    ).toBe(0);
  });

  it.each([
    [
      "a missing verify currency",
      { currency: undefined },
      ["currency"],
      { currency: "missing" },
    ],
    [
      "a non-NGN verify currency",
      { currency: "USD" },
      ["currency"],
      { currency: "string_length_3" },
    ],
    [
      "a non-numeric verify amount",
      { amountPaid: "abc" },
      ["amountPaid"],
      { amountPaid: "string_length_3" },
    ],
    [
      "a negative verify amount",
      { amountPaid: "-5" },
      ["amountPaid"],
      { amountPaid: "string_length_2" },
    ],
    [
      "a zero verify amount",
      { amountPaid: "0" },
      ["amountPaid"],
      { amountPaid: "string_length_1" },
    ],
  ])(
    "rejects %s from sync without crediting",
    async (_label, verificationOverride, fields, fieldTypes) => {
      const transactionReference = `MNFY-BAD-VERIFY-${Date.now()}-${Math.random()}`;
      const fetchImpl = providerFetch({
        listed: [makeListedTransaction(transactionReference)],
        verified: {
          [transactionReference]: verificationOverride,
        },
      });
      const built = buildSyncApp(fetchImpl);
      const owner = await createAndLogin(ctx, built.request);
      await createStoredAccount(owner, `bad-verify-${Date.now()}`);

      const response = await built.request
        .post("/api/wallet/sync")
        .set(owner.authHeader)
        .send();

      expect(response.status).toBe(502);
      expect(response.body.error.details).toEqual({
        reason: "SYNC_VERIFICATION_SHAPE_INVALID",
        fields,
        fieldTypes,
      });
      expect(
        await ctx.db.collection("transactions").countDocuments({
          userId: owner.user._id,
          reason: "wallet_funding",
        }),
      ).toBe(0);
      expect(
        await ctx.db.collection("monnify_transactions").countDocuments({
          transactionReference,
        }),
      ).toBe(0);
    },
  );

  it("credits decimal-string verify amounts exactly in integer kobo", async () => {
    const firstReference = `MNFY-DECIMAL-100-${Date.now()}`;
    const secondReference = `MNFY-DECIMAL-100050-${Date.now()}`;
    const fetchImpl = providerFetch({
      listed: [
        makeListedTransaction(firstReference),
        makeListedTransaction(secondReference),
      ],
      verified: {
        [firstReference]: { amountPaid: "100.00" },
        [secondReference]: { amountPaid: "1000.50" },
      },
    });
    const built = buildSyncApp(fetchImpl, 0);
    const owner = await createAndLogin(ctx, built.request);
    await createStoredAccount(owner, `decimal-verify-${Date.now()}`);

    const response = await built.request
      .post("/api/wallet/sync")
      .set(owner.authHeader)
      .send();

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      checked: 2,
      credited: 2,
      alreadyCredited: 0,
      ignored: 0,
      flagged: 0,
      wallet: { balance: 1100.5 },
    });
    expect(
      await ctx.db.collection("wallets").findOne({ userId: owner.user._id }),
    ).toMatchObject({ balanceKobo: 110050 });
    const firstTransaction = await ctx.db
      .collection("monnify_transactions")
      .findOne({ transactionReference: firstReference });
    expect(firstTransaction).toMatchObject({
      grossAmountKobo: 10000,
      creditedAmountKobo: 10000,
      feeKobo: 0,
    });
    const secondTransaction = await ctx.db
      .collection("monnify_transactions")
      .findOne({ transactionReference: secondReference });
    expect(secondTransaction).toMatchObject({
      grossAmountKobo: 100050,
      creditedAmountKobo: 100050,
      feeKobo: 0,
    });
  });

  it("does not query payments while reserved account setup is processing", async () => {
    const fetchImpl = providerFetch();
    const built = buildSyncApp(fetchImpl);
    const owner = await createAndLogin(ctx, built.request);
    await createStoredAccount(owner, `processing-account-${Date.now()}`);
    await ctx.db.collection("wallet_accounts").updateOne(
      { userId: owner.user._id },
      { $set: { status: "PROCESSING", accounts: [] } },
    );

    const response = await built.request
      .post("/api/wallet/sync")
      .set(owner.authHeader)
      .send();

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("WALLET_ACCOUNT_PROCESSING");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
