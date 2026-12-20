import { afterEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import AdminDashboardPage from "./dashboard";

const state = vi.hoisted(() => ({ api: null, user: null }));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => state.api,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => state.user,
}));

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
  state.api = null;
  state.user = null;
});

describe("admin dashboard queue status counters", () => {
  it("loads and displays queue statistics", async () => {
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/admin/users?limit=50") return { users: [] };
      if (endpoint === "/services") return { services: [] };
      if (endpoint === "/audit-logs?limit=50") return { logs: [] };
      if (endpoint === "/staff/queue/stats") {
        return {
          stats: {
            pending: 5,
            processing: 4,
            completed: 3,
            rejected: 2,
            pendingTooLong: 1,
          },
        };
      }
      throw new Error("Unexpected API endpoint");
    });
    state.api = {
      get,
      post: vi.fn(),
      mockMode: false,
      apiConfigured: true,
    };
    state.user = { currentUser: { id: "admin-1", role: "admin" } };

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>,
    );

    const counters = document.querySelector(
      '[aria-label="Queue status counters"]',
    );
    await waitFor(() => {
      expect(counters.textContent).toContain("Pending5");
      expect(counters.textContent).toContain("Processing4");
      expect(counters.textContent).toContain("Pending too long1");
    });
    expect(get).toHaveBeenCalledWith("/staff/queue/stats");
  });
});
