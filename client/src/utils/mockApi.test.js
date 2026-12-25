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

  it("returns only open forms from mock admin actions and keeps server-side versioning", async () => {
    resetMockState();
    const created = await mockRequest("/admin/forms", {
      method: "POST",
      body: {
        title: "Mock Grant",
        price: 500,
        fields: [
          { label: "NIN", type: "text" },
          { label: "Full name", type: "text" },
        ],
      },
    });
    expect(created.form.status).toBe("draft");
    expect(created.form.version).toBe(1);
    expect(created.form.fields[0]).toMatchObject({
      key: "nin",
      sensitive: true,
    });

    const blocked = await mockRequest("/admin/forms", {
      method: "POST",
      body: {
        title: "Blocked",
        fields: [{ label: "Card number", type: "text" }],
      },
    }).catch((error) => error);
    expect(blocked.code).toBe("BLOCKED_FIELD");

    const opened = await mockRequest(`/admin/forms/${created.form.id}/open`, {
      method: "POST",
    });
    expect(opened.form.status).toBe("open");

    const updated = await mockRequest(`/admin/forms/${created.form.id}`, {
      method: "PATCH",
      body: {
        price: 1000,
        fields: created.form.fields,
      },
    });
    expect(updated.form.version).toBe(2);
    expect(updated.form.price).toBe(1000);

    const list = await mockRequest("/admin/forms");
    expect(list.forms.find((form) => form.id === created.form.id)).toMatchObject(
      {
        status: "open",
        price: 1000,
        version: 2,
        submissionCount: 0,
      },
    );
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
