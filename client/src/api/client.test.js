import { describe, it, expect, vi, afterEach } from "vitest";

import { createApiClient } from "@/api/client";
import * as tokenStore from "@/api/tokenStore";

afterEach(() => {
  tokenStore.clearTokens();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("api client and token store", () => {
  it("keeps the access token in memory only and never writes it to localStorage", () => {
    localStorage.setItem("dosaclick_refresh_token", "legacy-refresh-token");
    tokenStore.setTokens({
      accessToken: "mem-only-access-token",
      refreshToken: "persisted-refresh-token",
    });

    expect(tokenStore.getAccessToken()).toBe("mem-only-access-token");
    expect(JSON.stringify(localStorage)).not.toContain("mem-only-access-token");
    expect(localStorage.getItem("dosaclick_refresh_token")).toBeNull();
  });

  it("refreshes once on 401 and retries the original request with the new token", async () => {
    tokenStore.setTokens({ accessToken: "expired-access" });

    const fetchImpl = vi.fn(async (url, init) => {
      if (url.endsWith("/auth/refresh")) {
        return new Response(
          JSON.stringify({
            success: true,
            accessToken: "fresh-access",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (init.headers.Authorization === "Bearer expired-access") {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: "TOKEN_EXPIRED", message: "Expired" },
          }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response(JSON.stringify({ success: true, balance: 2500 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const client = createApiClient({
      baseUrl: "http://127.0.0.1:4000/api",
      fetchImpl,
      tokenStore,
    });

    const res = await client.get("/wallet");
    expect(res.balance).toBe(2500);
    expect(tokenStore.getAccessToken()).toBe("fresh-access");
    const refreshRequest = fetchImpl.mock.calls.find(([url]) =>
      url.endsWith("/auth/refresh"),
    )[1];
    expect(refreshRequest.credentials).toBe("include");
    expect(refreshRequest.headers["X-Requested-With"]).toBe("XMLHttpRequest");
    expect(refreshRequest.body).toBeUndefined();
    expect(localStorage.getItem("dosaclick_refresh_token")).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});
