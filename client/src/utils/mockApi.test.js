import { describe, it, expect } from "vitest";
import { mockRequest, DEMO_WALLET } from "@/utils/mockApi";

describe("mock dashboard data", () => {
  it("returns an obviously fake wallet balance and transactions", async () => {
    const wallet = await mockRequest("/wallet");
    expect(wallet.balance).toBe(DEMO_WALLET.balance);

    const transactions = await mockRequest("/wallet/transactions?limit=5");
    expect(Array.isArray(transactions)).toBe(true);
    expect(transactions.length).toBeGreaterThan(0);
    expect(transactions[0].title).toMatch(/demo|fake/i);
  });
});
