import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import AdminDashboardPage, { AdminOverviewPage } from "./dashboard";

const state = vi.hoisted(() => ({ api: null }));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => state.api,
}));

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
  state.api = null;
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
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<AdminDashboardPage />}>
            <Route index element={<AdminOverviewPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Pending requests")).toBeTruthy();
      expect(screen.getByText("5")).toBeTruthy();
      expect(screen.getByText("Processing requests")).toBeTruthy();
      expect(screen.getByText("Pending too long")).toBeTruthy();
      expect(screen.getByText("1")).toBeTruthy();
    });
    expect(get).toHaveBeenCalledWith("/staff/queue/stats");
  });
});
