import { describe, expect, it, vi } from "vitest";

import { MonnifyClient } from "../src/services/monnify.js";

const jsonResponse = (status, data) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
});

const makeClient = (fetchImpl, now) =>
  new MonnifyClient({
    apiKey: "test-api-key",
    secretKey: "test-secret-key",
    contractCode: "test-contract-code",
    fetchImpl,
    now,
  });

describe("Monnify client", () => {
  it("caches the token and renews it before the documented expiry", async () => {
    let currentTime = 1_000_000;
    const fetchImpl = vi.fn(async () =>
      jsonResponse(200, {
        requestSuccessful: true,
        responseBody: {
          accessToken: `token-${fetchImpl.mock.calls.length}`,
          expiresIn: 3600,
        },
      }),
    );
    const client = makeClient(fetchImpl, () => currentTime);

    expect(await client.getAccessToken()).toBe("token-1");
    expect(await client.getAccessToken()).toBe("token-1");
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    currentTime += 3600 * 1000 - 60_000;
    expect(await client.getAccessToken()).toBe("token-2");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0][0]).toBe(
      "https://sandbox.monnify.com/api/v1/auth/login",
    );
  });

  it("renews on a reserved-account 401 and retries once", async () => {
    let tokenCount = 0;
    const fetchImpl = vi.fn(async (url) => {
      if (url.endsWith("/api/v1/auth/login")) {
        tokenCount += 1;
        return jsonResponse(200, {
          requestSuccessful: true,
          responseBody: {
            accessToken: `token-${tokenCount}`,
            expiresIn: 3600,
          },
        });
      }
      if (url.endsWith("/api/v2/bank-transfer/reserved-accounts")) {
        if (fetchImpl.mock.calls.filter(([callUrl]) =>
          callUrl.endsWith("/api/v2/bank-transfer/reserved-accounts"),
        ).length === 1) {
          return jsonResponse(401, {});
        }
        return jsonResponse(200, {
          requestSuccessful: true,
          responseBody: { accountReference: "stable-ref" },
        });
      }
      throw new Error("Unexpected Monnify endpoint.");
    });
    const client = makeClient(fetchImpl, () => 1_000_000);

    const result = await client.createReservedAccount({
      accountReference: "stable-ref",
      accountName: "Test User",
      customerEmail: "test@example.com",
      customerName: "Test User",
      bvn: "12345678901",
    });

    expect(result.accountReference).toBe("stable-ref");
    expect(tokenCount).toBe(2);
    const accountCalls = fetchImpl.mock.calls.filter(([url]) =>
      url.endsWith("/api/v2/bank-transfer/reserved-accounts"),
    );
    expect(accountCalls).toHaveLength(2);
    expect(accountCalls[0][1].headers.Authorization).toBe("Bearer token-1");
    expect(accountCalls[1][1].headers.Authorization).toBe("Bearer token-2");
    expect(JSON.parse(accountCalls[0][1].body)).toMatchObject({
      accountReference: "stable-ref",
      bvn: "12345678901",
      getAllAvailableBanks: true,
    });
  });

  it("queries transaction verification with the documented reference parameter", async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (url.endsWith("/api/v1/auth/login")) {
        return jsonResponse(200, {
          requestSuccessful: true,
          responseBody: { accessToken: "verify-token", expiresIn: 3600 },
        });
      }
      return jsonResponse(200, {
        requestSuccessful: true,
        responseBody: {
          transactionReference: "MNFY|TEST|123",
          paymentStatus: "PAID",
        },
      });
    });
    const client = makeClient(fetchImpl, () => 1_000_000);

    await client.verifyTransaction("MNFY|TEST|123");

    const [url, options] = fetchImpl.mock.calls[1];
    expect(new URL(url).pathname).toBe(
      "/api/v2/merchant/transactions/query",
    );
    expect(new URL(url).searchParams.get("transactionReference")).toBe(
      "MNFY|TEST|123",
    );
    expect(options.method).toBe("GET");
    expect(options.headers.Authorization).toBe("Bearer verify-token");
  });

  it("uses the documented zero-based reserved-account transaction endpoint", async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (url.endsWith("/api/v1/auth/login")) {
        return jsonResponse(200, {
          requestSuccessful: true,
          responseBody: { accessToken: "sync-token", expiresIn: 3600 },
        });
      }
      return jsonResponse(200, {
        requestSuccessful: true,
        responseBody: { content: [] },
      });
    });
    const client = makeClient(fetchImpl, () => 1_000_000);

    await client.listReservedAccountTransactions("reserved/ref + 1", 0, 25);

    const [url, options] = fetchImpl.mock.calls[1];
    const parsedUrl = new URL(url);
    expect(parsedUrl.pathname).toBe(
      "/api/v1/bank-transfer/reserved-accounts/transactions",
    );
    expect(parsedUrl.searchParams.get("accountReference")).toBe(
      "reserved/ref + 1",
    );
    expect(parsedUrl.searchParams.get("page")).toBe("0");
    expect(parsedUrl.searchParams.get("size")).toBe("25");
    expect(options.method).toBe("GET");
    expect(options.headers.Authorization).toBe("Bearer sync-token");
  });

  it("logs only the safe provider status and response code on rejection", async () => {
    const logger = { warn: vi.fn() };
    const fetchImpl = vi.fn(async (url) => {
      if (url.endsWith("/api/v1/auth/login")) {
        return jsonResponse(200, {
          requestSuccessful: true,
          responseBody: { accessToken: "request-token", expiresIn: 3600 },
        });
      }
      return jsonResponse(400, {
        requestSuccessful: false,
        responseCode: "RCE_01",
        responseMessage: "Sensitive provider detail must not be logged.",
      });
    });
    const client = new MonnifyClient({
      apiKey: "test-api-key",
      secretKey: "test-secret-key",
      contractCode: "test-contract-code",
      fetchImpl,
      logger,
    });

    await expect(
      client.createReservedAccount({
        accountReference: "test-reference",
        accountName: "Test User",
        customerEmail: "test@example.test",
        customerName: "Test User",
      }),
    ).rejects.toMatchObject({ code: "MONNIFY_REQUEST_FAILED" });

    expect(logger.warn).toHaveBeenCalledWith(
      "Monnify request was rejected",
      {
        method: "POST",
        endpoint: "/api/v2/bank-transfer/reserved-accounts",
        httpStatus: 400,
        providerCode: "RCE_01",
        requestSuccessful: false,
      },
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(
      "Sensitive provider detail",
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("test-reference");
  });
});
