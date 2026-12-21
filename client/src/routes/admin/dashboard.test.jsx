import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import AdminDashboardPage, {
  AdminOverviewPage,
  AdminStaffPage,
} from "./dashboard";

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

  it("lets admins edit staff details/password and delete staff from the admin panel", async () => {
    const staff = {
      id: "staff-1",
      name: "Staff User",
      email: "staff@example.test",
      phone: "08012345678",
      role: "staff",
      status: "active",
    };
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/admin/users?limit=50") {
        return {
          users: [
            staff,
            {
              id: "user-1",
              name: "Regular User",
              email: "user@example.test",
              role: "user",
              status: "active",
            },
          ],
        };
      }
      if (endpoint === "/services") return { services: [] };
      if (endpoint === "/audit-logs?limit=50") return { logs: [] };
      if (endpoint === "/staff/queue/stats") return { stats: {} };
      throw new Error("Unexpected API endpoint");
    });
    const patch = vi.fn(async () => ({ success: true }));
    const post = vi.fn(async () => ({ success: true }));
    const del = vi.fn(async () => ({ success: true, deleted: true }));
    state.api = {
      get,
      post,
      patch,
      del,
      mockMode: false,
      apiConfigured: true,
    };

    const { container } = render(
      <MemoryRouter initialEntries={["/admin/staff"]}>
        <Routes>
          <Route path="/admin" element={<AdminDashboardPage />}>
            <Route path="staff" element={<AdminStaffPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Staff User")).toBeTruthy();
    expect(screen.queryByText("Regular User")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Edit Staff User" }));
    fireEvent.change(container.querySelector('input[name="name"]'), {
      target: { value: "Staff Renamed" },
    });
    fireEvent.change(container.querySelector('input[name="password"]'), {
      target: { value: "NewPassword123!" },
    });
    fireEvent.change(container.querySelector('select[name="role"]'), {
      target: { value: "admin" },
    });
    fireEvent.change(container.querySelector('select[name="status"]'), {
      target: { value: "suspended" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(patch).toHaveBeenCalledWith(
        "/admin/users/staff-1",
        { name: "Staff Renamed", role: "admin", status: "suspended" },
        { auth: true },
      );
      expect(post).toHaveBeenCalledWith(
        "/admin/users/staff-1/password",
        { password: "NewPassword123!" },
        { auth: true },
      );
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete Staff User" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete Staff User" }));
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(del).toHaveBeenCalledWith("/admin/users/staff-1", { auth: true });
    });
  });
});
