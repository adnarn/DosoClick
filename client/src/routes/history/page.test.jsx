import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import ApiContext from "@/contexts/ApiContext";
import HistoryPage from "@/routes/history/page";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("HistoryPage", () => {
  it("loads server history and displays masked inputs only", async () => {
    const api = {
      loading: false,
      error: null,
      mockMode: false,
      apiConfigured: true,
      get: vi.fn().mockResolvedValue({
        entries: [
          {
            id: "req-1",
            serviceId: "nin-verification",
            serviceName: "NIN Verification",
            category: "identity",
            amount: 1000,
            currency: "NGN",
            status: "completed",
            reference: "MOCK-NIN-0001",
            maskedInputs: { nin: "12*******01" },
            inputs: { nin: "SHOULD-NOT-RENDER" },
            mock: true,
            createdAt: "2026-01-05T09:00:00.000Z",
          },
        ],
      }),
      post: vi.fn(),
      put: vi.fn(),
      patch: vi.fn(),
      del: vi.fn(),
    };

    render(
      <ApiContext.Provider value={api}>
        <MemoryRouter>
          <HistoryPage />
        </MemoryRouter>
      </ApiContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText("NIN Verification")).toBeTruthy();
    });

    expect(api.get).toHaveBeenCalledWith("/services/history");
    expect(document.body.textContent).toContain("12*******01");
    expect(document.body.textContent).not.toContain("SHOULD-NOT-RENDER");
  });

  it("displays the PIN quantity for multi-PIN history entries", async () => {
    const api = {
      loading: false,
      error: null,
      mockMode: false,
      apiConfigured: true,
      get: vi.fn().mockResolvedValue({
        entries: [
          {
            id: "req-multi",
            serviceId: "waec-checker-pin",
            serviceName: "Checker PIN",
            category: "waec",
            amount: 10500,
            quantity: 3,
            currency: "NGN",
            status: "completed",
            reference: "SRV-PIN-MULTI",
            maskedInputs: {},
            createdAt: "2026-01-05T09:00:00.000Z",
          },
        ],
      }),
      post: vi.fn(),
      put: vi.fn(),
      patch: vi.fn(),
      del: vi.fn(),
    };

    render(
      <ApiContext.Provider value={api}>
        <MemoryRouter>
          <HistoryPage />
        </MemoryRouter>
      </ApiContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Checker PIN")).toBeTruthy();
    });
    expect(screen.getByText("3 PINs")).toBeTruthy();
  });
});
