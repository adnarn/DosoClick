import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import ApiContext from "@/contexts/ApiContext";
import WalletPage from "@/routes/wallet/page";
import { formatNaira } from "@/utils/formatNaira";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("WalletPage", () => {
  it("loads balance and transactions from the server and shows fund placeholder", async () => {
    const api = {
      loading: false,
      error: null,
      mockMode: false,
      apiConfigured: true,
      get: vi.fn((path) => {
        if (path === "/wallet") {
          return Promise.resolve({
            balance: 4000,
            currency: "NGN",
            updatedAt: "2026-01-05T09:00:00.000Z",
          });
        }
        return Promise.resolve({
          transactions: [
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
          ],
        });
      }),
      post: vi.fn(),
      put: vi.fn(),
      patch: vi.fn(),
      del: vi.fn(),
    };

    render(
      <ApiContext.Provider value={api}>
        <MemoryRouter>
          <WalletPage />
        </MemoryRouter>
      </ApiContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(formatNaira(4000))).toBeTruthy();
    });

    expect(api.get).toHaveBeenCalledWith("/wallet");
    expect(api.get).toHaveBeenCalledWith("/wallet/transactions?limit=50");
    expect(screen.getByText("Service purchase")).toBeTruthy();
    expect(screen.getByText("Wallet funding")).toBeTruthy();

    const fundBtn = screen.getByRole("button", {
      name: /payment provider coming soon/i,
    });
    expect(fundBtn.disabled).toBe(true);
  });
});
