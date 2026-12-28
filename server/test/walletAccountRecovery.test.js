import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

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

describe("reserved account recovery", () => {
  it("marks explicit provider rejections failed instead of leaving setup processing", async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (url.endsWith("/api/v1/auth/login")) {
        return jsonResponse(200, {
          requestSuccessful: true,
          responseBody: { accessToken: "recovery-token", expiresIn: 3600 },
        });
      }
      if (url.endsWith("/api/v2/bank-transfer/reserved-accounts")) {
        return jsonResponse(400, {
          requestSuccessful: false,
          responseCode: "INVALID_BVN",
        });
      }
      throw new Error("Unexpected Monnify endpoint.");
    });
    vi.stubGlobal("fetch", fetchImpl);
    const built = buildApp(ctx, {
      env: {
        MONNIFY_API_KEY: "recovery-test-key",
        MONNIFY_SECRET_KEY: "recovery-test-secret",
        MONNIFY_CONTRACT_CODE: "recovery-test-contract",
      },
    });
    const owner = await createAndLogin(ctx, built.request);
    await ctx.db
      .collection("users")
      .updateOne({ _id: owner.user._id }, { $set: { emailVerified: true } });

    const response = await built.request
      .post("/api/wallet/account")
      .set(owner.authHeader)
      .send({ bvn: "12345678901", consent: true });

    expect(response.status).toBe(502);
    expect(
      await ctx.db.collection("wallet_accounts").findOne({
        userId: owner.user._id,
      }),
    ).toMatchObject({ status: "FAILED", accounts: [] });
  });

  it("retries a stale local reservation only after explicit provider-absence confirmation", async () => {
    let accountCreateCount = 0;
    const fetchImpl = vi.fn(async (url, options = {}) => {
      if (url.endsWith("/api/v1/auth/login")) {
        return jsonResponse(200, {
          requestSuccessful: true,
          responseBody: { accessToken: "recovery-token", expiresIn: 3600 },
        });
      }
      if (url.endsWith("/api/v2/bank-transfer/reserved-accounts")) {
        accountCreateCount += 1;
        const requestBody = JSON.parse(options.body);
        return jsonResponse(200, {
          requestSuccessful: true,
          responseBody: {
            accountReference: requestBody.accountReference,
            status: "ACTIVE",
            accounts: [
              { accountNumber: "0123456789", bankName: "Test Bank" },
            ],
          },
        });
      }
      throw new Error("Unexpected Monnify endpoint.");
    });
    vi.stubGlobal("fetch", fetchImpl);
    const built = buildApp(ctx, {
      env: {
        MONNIFY_API_KEY: "recovery-test-key",
        MONNIFY_SECRET_KEY: "recovery-test-secret",
        MONNIFY_CONTRACT_CODE: "recovery-test-contract",
      },
    });
    const owner = await createAndLogin(ctx, built.request);
    await ctx.db
      .collection("users")
      .updateOne({ _id: owner.user._id }, { $set: { emailVerified: true } });
    const accountReference = `DOSACLICK-${owner.user.id}`;
    await ctx.db.collection("wallet_accounts").insertOne({
      userId: owner.user._id,
      accountReference,
      accounts: [],
      status: "PROCESSING",
      createdAt: new Date(Date.now() - 10 * 60 * 1000),
      updatedAt: new Date(Date.now() - 10 * 60 * 1000),
    });

    const stillProcessing = await built.request
      .post("/api/wallet/account")
      .set(owner.authHeader)
      .send({ bvn: "12345678901", consent: true });

    expect(stillProcessing.status).toBe(202);
    expect(accountCreateCount).toBe(0);

    const retried = await built.request
      .post("/api/wallet/account")
      .set(owner.authHeader)
      .send({
        bvn: "12345678901",
        consent: true,
        retryNoProviderAccount: true,
      });

    expect(retried.status).toBe(201);
    expect(retried.body.account).toMatchObject({
      accountReference,
      status: "ACTIVE",
      accounts: [{ accountNumber: "0123456789", bankName: "Test Bank" }],
    });
    expect(accountCreateCount).toBe(1);
    const providerRequest = fetchImpl.mock.calls.find(([url]) =>
      url.endsWith("/api/v2/bank-transfer/reserved-accounts"),
    );
    expect(JSON.parse(providerRequest[1].body)).not.toHaveProperty(
      "retryNoProviderAccount",
    );
  });
});
