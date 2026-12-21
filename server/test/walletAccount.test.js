import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  buildApp,
  createAndLogin,
  createTestContext,
} from "./helpers.js";

const BVN_VALUE = "12345678901";
const NIN_VALUE = "10987654321";
const ACCOUNT_NUMBER = "0123456789";

const jsonResponse = (status, data) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
});

const setupMonnify = (ctx, fetchImpl) => {
  vi.stubGlobal("fetch", fetchImpl);
  return buildApp(ctx, {
    env: {
      MONNIFY_API_KEY: "test-api-key",
      MONNIFY_SECRET_KEY: "test-secret-key",
      MONNIFY_CONTRACT_CODE: "test-contract-code",
    },
  });
};

const createProviderFetch = () =>
  vi.fn(async (url, options = {}) => {
    if (url.endsWith("/api/v1/auth/login")) {
      return jsonResponse(200, {
        requestSuccessful: true,
        responseBody: { accessToken: "mock-access-token", expiresIn: 3600 },
      });
    }

    if (url.endsWith("/api/v2/bank-transfer/reserved-accounts")) {
      const request = JSON.parse(options.body);
      return jsonResponse(200, {
        requestSuccessful: true,
        responseBody: {
          accountReference: request.accountReference,
          status: "ACTIVE",
          bvn: request.bvn,
          nin: request.nin,
          customerEmail: request.customerEmail,
          accounts: [
            {
              accountNumber: ACCOUNT_NUMBER,
              bankName: "Moniepoint Microfinance Bank",
              bankCode: "50515",
              accountName: request.accountName,
            },
          ],
        },
      });
    }

    throw new Error("Unexpected Monnify endpoint.");
  });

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

describe("reserved wallet accounts", () => {
  it("creates one documented reserved account and stores only safe account details", async () => {
    const fetchImpl = createProviderFetch();
    const built = setupMonnify(ctx, fetchImpl);
    const owner = await createAndLogin(ctx, built.request);
    const other = await createAndLogin(ctx, built.request);
    await ctx.db
      .collection("users")
      .updateOne({ _id: owner.user._id }, { $set: { emailVerified: true } });
    await ctx.db
      .collection("users")
      .updateOne({ _id: other.user._id }, { $set: { emailVerified: true } });

    const created = await built.request
      .post("/api/wallet/account")
      .set(owner.authHeader)
      .send({ bvn: BVN_VALUE, consent: true });

    expect(created.status).toBe(201);
    expect(created.body.account).toMatchObject({
      accountReference: `DOSACLICK-${owner.user.id}`,
      status: "ACTIVE",
      accounts: [
        { accountNumber: ACCOUNT_NUMBER, bankName: "Moniepoint Microfinance Bank" },
      ],
    });
    expect(JSON.stringify(created.body)).not.toContain(BVN_VALUE);
    expect(JSON.stringify(created.body)).not.toContain(NIN_VALUE);
    expect(JSON.stringify(created.body)).not.toContain(owner.email);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const loginCall = fetchImpl.mock.calls.find(([url]) =>
      url.endsWith("/api/v1/auth/login"),
    );
    expect(loginCall[1].method).toBe("POST");
    expect(loginCall[1].headers.Authorization).toMatch(/^Basic /);

    const createCall = fetchImpl.mock.calls.find(([url]) =>
      url.endsWith("/api/v2/bank-transfer/reserved-accounts"),
    );
    const providerPayload = JSON.parse(createCall[1].body);
    expect(providerPayload).toMatchObject({
      accountReference: `DOSACLICK-${owner.user.id}`,
      accountName: owner.user.name,
      currencyCode: "NGN",
      contractCode: "test-contract-code",
      customerEmail: owner.email,
      customerName: owner.user.name,
      bvn: BVN_VALUE,
      getAllAvailableBanks: true,
    });
    expect(Object.keys(providerPayload).sort()).toEqual(
      [
        "accountReference",
        "accountName",
        "currencyCode",
        "contractCode",
        "customerEmail",
        "customerName",
        "bvn",
        "getAllAvailableBanks",
      ].sort(),
    );
    expect(providerPayload).not.toHaveProperty("consent");

    const saved = await ctx.db
      .collection("wallet_accounts")
      .findOne({ userId: owner.user._id });
    expect(saved).toMatchObject({
      accountReference: `DOSACLICK-${owner.user.id}`,
      status: "ACTIVE",
      accounts: [
        { accountNumber: ACCOUNT_NUMBER, bankName: "Moniepoint Microfinance Bank" },
      ],
    });
    expect(JSON.stringify(saved)).not.toContain(BVN_VALUE);
    expect(JSON.stringify(saved)).not.toContain(NIN_VALUE);
    expect(JSON.stringify(saved)).not.toContain(owner.email);
    expect(saved.accounts[0]).not.toHaveProperty("bankCode");
    expect(saved.accounts[0]).not.toHaveProperty("accountName");
    expect(ctx.logs.join("\n")).not.toContain(BVN_VALUE);
    expect(ctx.logs.join("\n")).not.toContain(NIN_VALUE);

    const ownerAccount = await built.request
      .get("/api/wallet/account")
      .set(owner.authHeader);
    const otherAccount = await built.request
      .get("/api/wallet/account")
      .set(other.authHeader);
    expect(ownerAccount.body.account.accountReference).toBe(
      `DOSACLICK-${owner.user.id}`,
    );
    expect(otherAccount.body.account).toBeNull();
  });

  it("requires verified email, consent and a valid BVN or NIN", async () => {
    const fetchImpl = createProviderFetch();
    const built = setupMonnify(ctx, fetchImpl);
    const unverified = await createAndLogin(ctx, built.request);

    const unverifiedResponse = await built.request
      .post("/api/wallet/account")
      .set(unverified.authHeader)
      .send({ bvn: BVN_VALUE, consent: true });
    expect(unverifiedResponse.status).toBe(403);
    expect(unverifiedResponse.body.error.code).toBe(
      "EMAIL_VERIFICATION_REQUIRED",
    );

    await ctx.db.collection("users").updateOne(
      { _id: unverified.user._id },
      { $set: { emailVerified: true } },
    );
    for (const payload of [
      { bvn: BVN_VALUE },
      { bvn: "123", consent: true },
      { consent: true },
      { nin: NIN_VALUE, consent: false },
    ]) {
      const response = await built.request
        .post("/api/wallet/account")
        .set(unverified.authHeader)
        .send(payload);
      expect(response.status).toBe(400);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rate limits account endpoint attempts", async () => {
    const fetchImpl = createProviderFetch();
    const built = setupMonnify(ctx, fetchImpl);
    const owner = await createAndLogin(ctx, built.request);
    await ctx.db
      .collection("users")
      .updateOne({ _id: owner.user._id }, { $set: { emailVerified: true } });

    const responses = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      responses.push(
        await built.request
          .post("/api/wallet/account")
          .set(owner.authHeader)
          .send({ nin: NIN_VALUE, consent: true }),
      );
    }

    expect(responses.slice(0, 5).every((response) => response.status !== 429))
      .toBe(true);
    expect(responses[5].status).toBe(429);
    expect(responses[5].body.error.code).toBe("ACCOUNT_RATE_LIMITED");
    expect(
      fetchImpl.mock.calls.filter(([url]) =>
        url.endsWith("/api/v2/bank-transfer/reserved-accounts"),
      ),
    ).toHaveLength(1);
  });

  it("does not create a second provider account on duplicate or timed-out retries", async () => {
    let releaseProviderResponse;
    let notifyProviderCall;
    const providerCalled = new Promise((resolve) => {
      notifyProviderCall = resolve;
    });
    const fetchImpl = vi.fn(async (url, options = {}) => {
      if (url.endsWith("/api/v1/auth/login")) {
        return jsonResponse(200, {
          requestSuccessful: true,
          responseBody: { accessToken: "mock-access-token", expiresIn: 3600 },
        });
      }
      if (url.endsWith("/api/v2/bank-transfer/reserved-accounts")) {
        const request = JSON.parse(options.body);
        notifyProviderCall();
        await new Promise((resolve) => {
          releaseProviderResponse = resolve;
        });
        return jsonResponse(200, {
          requestSuccessful: true,
          responseBody: {
            accountReference: request.accountReference,
            status: "ACTIVE",
            accounts: [
              { accountNumber: ACCOUNT_NUMBER, bankName: "Moniepoint" },
            ],
          },
        });
      }
      throw new Error("Unexpected Monnify endpoint.");
    });
    const built = setupMonnify(ctx, fetchImpl);
    const owner = await createAndLogin(ctx, built.request);
    await ctx.db
      .collection("users")
      .updateOne({ _id: owner.user._id }, { $set: { emailVerified: true } });

    const firstPromise = built.request
      .post("/api/wallet/account")
      .set(owner.authHeader)
      .send({ nin: NIN_VALUE, consent: true })
      .then((response) => response);
    await providerCalled;
    const second = await built.request
      .post("/api/wallet/account")
      .set(owner.authHeader)
      .send({ nin: NIN_VALUE, consent: true });
    expect(second.status).toBe(202);
    releaseProviderResponse();
    const first = await firstPromise;
    expect(first.status).toBe(201);
    expect(
      fetchImpl.mock.calls.filter(([url]) =>
        url.endsWith("/api/v2/bank-transfer/reserved-accounts"),
      ),
    ).toHaveLength(1);

    const retryOwner = await createAndLogin(ctx, built.request);
    await ctx.db
      .collection("users")
      .updateOne({ _id: retryOwner.user._id }, { $set: { emailVerified: true } });
    let providerPostCount = 0;
    const timeoutFetch = vi.fn(async (url) => {
      if (url.endsWith("/api/v1/auth/login")) {
        return jsonResponse(200, {
          requestSuccessful: true,
          responseBody: { accessToken: "timeout-access-token", expiresIn: 3600 },
        });
      }
      if (url.endsWith("/api/v2/bank-transfer/reserved-accounts")) {
        providerPostCount += 1;
        throw new Error("network timeout");
      }
      throw new Error("Unexpected Monnify endpoint.");
    });
    vi.stubGlobal("fetch", timeoutFetch);
    const timeoutBuilt = buildApp(ctx, {
      env: {
        MONNIFY_API_KEY: "test-api-key",
        MONNIFY_SECRET_KEY: "test-secret-key",
        MONNIFY_CONTRACT_CODE: "test-contract-code",
      },
    });

    const failed = await timeoutBuilt.request
      .post("/api/wallet/account")
      .set(retryOwner.authHeader)
      .send({ bvn: BVN_VALUE, consent: true });
    const retry = await timeoutBuilt.request
      .post("/api/wallet/account")
      .set(retryOwner.authHeader)
      .send({ bvn: BVN_VALUE, consent: true });
    expect(failed.status).toBe(502);
    expect(retry.status).toBe(202);
    expect(retry.body.account.status).toBe("PROCESSING");
    expect(providerPostCount).toBe(1);
    const savedRetry = await ctx.db
      .collection("wallet_accounts")
      .findOne({ userId: retryOwner.user._id });
    expect(JSON.stringify(savedRetry)).not.toContain(BVN_VALUE);
  });
});
