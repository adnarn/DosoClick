import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import ApiContext from "@/contexts/ApiContext";
import WalletPage from "@/routes/wallet/page";
import { formatNaira } from "@/utils/formatNaira";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const wallet = {
  balance: 4000,
  currency: "NGN",
  updatedAt: "2026-01-05T09:00:00.000Z",
};

const transactions = [
  {
    id: "tx-1",
    type: "debit",
    reason: "service_purchase",
    amount: 1000,
    balanceBefore: 5000,
    balanceAfter: 4000,
    status: "completed",
    reference: "DEBIT-001",
    createdAt: "2026-01-05T08:55:00.000Z",
  },
  {
    id: "tx-2",
    type: "credit",
    reason: "wallet_funding",
    amount: 5000,
    balanceBefore: 0,
    balanceAfter: 5000,
    status: "completed",
    reference: "FUND-001",
    createdAt: "2026-01-05T08:00:00.000Z",
  },
];

const renderWallet = (api) =>
  render(
    <ApiContext.Provider value={api}>
      <MemoryRouter>
        <WalletPage />
      </MemoryRouter>
    </ApiContext.Provider>,
  );

describe("WalletPage", () => {
  it("creates an account with consent, clears identifiers, and displays the account and fee", async () => {
    let account = null;
    const api = {
      loading: false,
      error: null,
      mockMode: false,
      apiConfigured: true,
      get: vi.fn(async (path) => {
        if (path === "/wallet") return wallet;
        if (path === "/wallet/account") {
          return { account, fundingFeeNaira: 100 };
        }
        return { transactions };
      }),
      post: vi.fn(async (path, body) => {
        if (path === "/wallet/account") {
          expect(body).toEqual({ bvn: "12345678901", consent: true });
          account = {
            accountReference: "reserved-account",
            status: "ACTIVE",
            accounts: [
              { accountNumber: "0123456789", bankName: "Demo Bank" },
            ],
          };
          return { account, fundingFeeNaira: 100 };
        }
        return { success: true };
      }),
      put: vi.fn(),
      patch: vi.fn(),
      del: vi.fn(),
    };

    renderWallet(api);

    expect(await screen.findByText(formatNaira(4000))).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Create bank account" })).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith("/wallet");
    expect(api.get).toHaveBeenCalledWith("/wallet/transactions?limit=50");
    expect(screen.getByText("Service purchase")).toBeTruthy();
    expect(screen.getByText("Wallet funding")).toBeTruthy();

    const [bvnInput] = screen.getAllByRole("textbox");
    fireEvent.change(bvnInput, {
      target: { value: "12345678901" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /I consent to DosaClick sending the BVN\/NIN/i,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Create bank account" }));

    await screen.findByText("Demo Bank");
    expect(screen.getByText("0123456789")).toBeTruthy();
    expect(screen.getByText(/funding fee of/i)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(api.post).toHaveBeenCalledWith("/wallet/account", {
      bvn: "12345678901",
      consent: true,
    });
  });

  it("refreshes payments for an existing account", async () => {
    const account = {
      accountReference: "reserved-account",
      status: "ACTIVE",
      accounts: [{ accountNumber: "0123456789", bankName: "Demo Bank" }],
    };
    const api = {
      loading: false,
      error: null,
      mockMode: false,
      apiConfigured: true,
      get: vi.fn(async (path) => {
        if (path === "/wallet") return wallet;
        if (path === "/wallet/account") {
          return { account, fundingFeeNaira: 100 };
        }
        return { transactions };
      }),
      post: vi.fn(async () => ({ success: true, credited: 1 })),
      put: vi.fn(),
      patch: vi.fn(),
      del: vi.fn(),
    };

    renderWallet(api);
    expect(await screen.findByText("Demo Bank")).toBeTruthy();
    expect(screen.getByText(/funding fee of/i)).toBeTruthy();
    expect(screen.getByText("0123456789")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh balance" }),
    );

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/wallet/sync", {});
    });
    expect(await screen.findByText(/1 missing payment/i)).toBeTruthy();
  });

  it("does not offer payment sync while account setup is processing", async () => {
    const api = {
      loading: false,
      error: null,
      mockMode: false,
      apiConfigured: true,
      get: vi.fn(async (path) => {
        if (path === "/wallet") return wallet;
        if (path === "/wallet/account") {
          return {
            account: {
              accountReference: "reserved-account",
              status: "PROCESSING",
              accounts: [],
            },
            fundingFeeNaira: 100,
          };
        }
        return { transactions: [] };
      }),
      post: vi.fn(),
      put: vi.fn(),
      patch: vi.fn(),
      del: vi.fn(),
    };

    renderWallet(api);

    expect(
      await screen.findByText(/previous account setup did not finish/i),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Refresh balance" }),
    ).toBeNull();
  });

  it("requires checking Monnify before retrying incomplete account setup", async () => {
    let account = {
      accountReference: "reserved-account",
      status: "PROCESSING",
      accounts: [],
    };
    const api = {
      loading: false,
      error: null,
      mockMode: false,
      apiConfigured: true,
      get: vi.fn(async (path) => {
        if (path === "/wallet") return wallet;
        if (path === "/wallet/account") {
          return { account, fundingFeeNaira: 100 };
        }
        return { transactions: [] };
      }),
      post: vi.fn(async (path, body) => {
        expect(body).toEqual({
          bvn: "12345678901",
          consent: true,
          retryNoProviderAccount: true,
        });
        account = {
          ...account,
          status: "ACTIVE",
          accounts: [{ accountNumber: "0123456789", bankName: "Demo Bank" }],
        };
        return { account, fundingFeeNaira: 100 };
      }),
      put: vi.fn(),
      patch: vi.fn(),
      del: vi.fn(),
    };

    renderWallet(api);
    expect(
      await screen.findByText(/previous account setup did not finish/i),
    ).toBeTruthy();

    fireEvent.change(screen.getAllByRole("textbox")[0], {
      target: { value: "12345678901" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /I consent to DosaClick sending the BVN\/NIN/i,
      }),
    );
    const retryButton = screen.getByRole("button", {
      name: "Retry account setup",
    });
    expect(retryButton.disabled).toBe(true);

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /I checked Monnify and confirm no reserved account exists/i,
      }),
    );
    expect(retryButton.disabled).toBe(false);
    fireEvent.click(retryButton);

    expect(await screen.findByText("Demo Bank")).toBeTruthy();
    expect(api.post).toHaveBeenCalledWith(
      "/wallet/account",
      {
        bvn: "12345678901",
        consent: true,
        retryNoProviderAccount: true,
      },
    );
  });
});
