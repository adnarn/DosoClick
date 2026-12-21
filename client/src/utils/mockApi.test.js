import { describe, it, expect } from "vitest";
import {
  mockRequest,
  DEMO_WALLET,
  resetMockState,
} from "@/utils/mockApi";

describe("mock dashboard data", () => {
  it("returns an obviously fake wallet balance and transactions", async () => {
    const wallet = await mockRequest("/wallet");
    expect(wallet.balance).toBe(DEMO_WALLET.balance);

    const txResponse = await mockRequest("/wallet/transactions?limit=5");
    expect(Array.isArray(txResponse.transactions)).toBe(true);
    expect(txResponse.transactions.length).toBeGreaterThan(0);
    expect(txResponse.transactions[0].title).toMatch(/demo|fake/i);
  });

  it("uses only obviously fake reserved-account data in mock mode", async () => {
    resetMockState();
    const empty = await mockRequest("/wallet/account");
    expect(empty.account).toBeNull();

    const created = await mockRequest("/wallet/account", {
      method: "POST",
      body: { bvn: "12345678901", consent: true },
    });
    expect(created.account.accounts[0]).toMatchObject({
      bankName: "Demo Bank",
      accountNumber: "0000000000",
    });
    expect(JSON.stringify(created)).not.toContain("12345678901");
  });
});
