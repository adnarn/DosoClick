import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { ApiProvider } from "@/contexts/ApiContext";
import { AuthContext } from "@/contexts/AuthContext";
import { DEMO_USER, DEMO_WALLET, resetMockState } from "@/utils/mockApi";
import { formatNaira } from "@/utils/formatNaira";
import WalletBalance from "@/components/WalletBalance";

beforeEach(() => {
  vi.stubEnv("VITE_USE_MOCK", "true");
  resetMockState();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

const renderWalletBalance = (user = DEMO_USER) =>
  render(
    <ApiProvider>
      <AuthContext.Provider value={{ currentUser: user, logout: () => {} }}>
        <MemoryRouter>
          <WalletBalance />
        </MemoryRouter>
      </AuthContext.Provider>
    </ApiProvider>,
  );

describe("WalletBalance", () => {
  it("fetches the mock wallet balance and links to the wallet page", async () => {
    renderWalletBalance();

    expect(screen.getByText("…")).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText(formatNaira(DEMO_WALLET.balance))).toBeTruthy();
    });

    const link = screen.getByRole("link", { name: /wallet balance/i });
    expect(link.getAttribute("href")).toBe("/wallet");
  });

  it("renders nothing without a signed-in user", () => {
    renderWalletBalance(null);
    expect(screen.queryByRole("link", { name: /wallet balance/i })).toBeNull();
  });
});
