import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import StaffQueuePage from "./queue";

const state = vi.hoisted(() => ({ api: null, user: null }));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => state.api,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => state.user,
}));

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const queueResponse = (page) => ({
  success: true,
  requests: [
    {
      id: "request-1",
      serviceId: "waec-verification",
      serviceName: "WAEC Verification",
      status: "pending",
      amount: 1000,
      currency: "NGN",
      maskedInputs: { candidate: "CA***01" },
      pendingTooLong: true,
    },
  ],
  pagination: { page, limit: 10, total: 15, totalPages: 2 },
});

afterEach(() => {
  vi.clearAllMocks();
  state.api = null;
  state.user = null;
});

describe("staff queue page", () => {
  it("filters by service, status, age and reference, paginates, and shows queue alerts", async () => {
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/staff/queue/stats") {
        return {
          stats: {
            pending: 2,
            processing: 1,
            completed: 3,
            rejected: 4,
            pendingTooLong: 1,
          },
        };
      }
      const params = new URLSearchParams(endpoint.split("?")[1]);
      return queueResponse(Number(params.get("page")) || 1);
    });
    state.api = {
      get,
      post: vi.fn(),
      mockMode: false,
      apiConfigured: true,
    };
    state.user = { currentUser: { id: "staff-1", role: "staff" } };

    render(
      <MemoryRouter>
        <StaffQueuePage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("WAEC Verification")).toBeTruthy();
    expect(screen.getAllByText("Pending too long").length).toBeGreaterThan(0);
    const counters = document.querySelector(
      '[aria-label="Queue status counters"]',
    );
    expect(counters.textContent).toContain("Pending2");
    expect(counters.textContent).toContain("Processing1");

    fireEvent.change(screen.getByLabelText("Filter by service"), {
      target: { value: "waec-verification" },
    });
    await waitFor(() => {
      expect(get.mock.calls.some(([url]) => url.includes("service=waec-verification"))).toBe(true);
    });

    fireEvent.change(screen.getByLabelText("Filter by status"), {
      target: { value: "processing" },
    });
    fireEvent.change(screen.getByLabelText("Filter by minimum age in hours"), {
      target: { value: "24" },
    });
    await waitFor(() => {
      expect(
        get.mock.calls.some(
          ([url]) =>
            url.includes("status=processing") && url.includes("minAgeHours=24"),
        ),
      ).toBe(true);
    });

    fireEvent.change(screen.getByLabelText("Search by reference"), {
      target: { value: "WAEC-REF" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Search queue" }));
    await waitFor(() => {
      expect(get.mock.calls.some(([url]) => url.includes("search=WAEC-REF"))).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => {
      expect(get.mock.calls.some(([url]) => url.includes("page=2"))).toBe(true);
    });
  });
});
