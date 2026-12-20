import { describe, it, expect } from "vitest";
import { mockRequest, DEMO_WALLET } from "@/utils/mockApi";

describe("mock dashboard data", () => {
  it("returns an obviously fake wallet balance and transactions", async () => {
    const wallet = await mockRequest("/wallet");
    expect(wallet.balance).toBe(DEMO_WALLET.balance);

    const txResponse = await mockRequest("/wallet/transactions?limit=5");
    expect(Array.isArray(txResponse.transactions)).toBe(true);
    expect(txResponse.transactions.length).toBeGreaterThan(0);
    expect(txResponse.transactions[0].title).toMatch(/demo|fake/i);
  });
});
