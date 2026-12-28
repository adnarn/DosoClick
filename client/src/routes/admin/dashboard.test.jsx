import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import AdminDashboardPage, {
  AdminAuditPage,
  AdminOverviewPage,
  AdminStaffPage,
  AdminUsersPage,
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

const renderAdminRoute = (route, childRoutes) =>
  render(
    <MemoryRouter initialEntries={[route]}>
      <Routes>
        <Route path="/admin" element={<AdminDashboardPage />}>
          {childRoutes}
        </Route>
      </Routes>
    </MemoryRouter>,
  );

const commonAdminGet = async (endpoint) => {
  if (endpoint === "/services") return { services: [] };
  if (endpoint === "/audit-logs?limit=50") return { logs: [] };
  if (endpoint === "/admin/webhook-events?limit=50") return { events: [] };
  if (endpoint === "/staff/queue/stats") return { stats: {} };
  throw new Error("Unexpected API endpoint");
};

describe("admin dashboard", () => {
  it("loads and displays queue statistics", async () => {
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/admin/users?limit=50") return { users: [] };
      if (endpoint === "/services") return { services: [] };
      if (endpoint === "/audit-logs?limit=50") return { logs: [] };
      if (endpoint === "/admin/webhook-events?limit=50") return { events: [] };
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

    renderAdminRoute("/admin", <Route index element={<AdminOverviewPage />} />);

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
      return commonAdminGet(endpoint);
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

    const { container } = renderAdminRoute(
      "/admin/staff",
      <Route path="staff" element={<AdminStaffPage />} />,
    );

    expect(await screen.findByText("Staff User")).toBeTruthy();
    expect(screen.queryByText("Regular User")).toBeNull();
    expect(screen.queryByRole("button", { name: /sync payments/i })).toBeNull();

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

  it("syncs a user's payments and displays safe webhook review events", async () => {
    const user = {
      id: "user-1",
      name: "Regular User",
      email: "user@example.test",
      role: "user",
      status: "active",
    };
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/admin/users?limit=50") return { users: [user] };
      if (endpoint === "/admin/webhook-events?limit=50") {
        return {
          events: [
            {
              id: "review-1",
              createdAt: "2026-01-05T09:00:00.000Z",
              metadata: {
                reason: "SYNC_ACCOUNT_REFERENCE_MISMATCH",
                transactionReference: "MNFY-REFERENCE",
                accountReference: "stored-account",
                observedAccountReference: "not-shown",
                source: "admin_sync",
              },
            },
          ],
        };
      }
      return commonAdminGet(endpoint);
    });
    const post = vi.fn(async () => ({
      success: true,
      credited: 1,
      alreadyCredited: 2,
      ignored: 1,
    }));
    state.api = {
      get,
      post,
      patch: vi.fn(),
      del: vi.fn(),
      mockMode: false,
      apiConfigured: true,
    };

    renderAdminRoute(
      "/admin/users",
      <>
        <Route path="users" element={<AdminUsersPage />} />
        <Route path="audit" element={<AdminAuditPage />} />
      </>,
    );

    expect(await screen.findByText("Regular User")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /sync payments/i }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/users/user-1/sync-payments",
        {},
        { auth: true },
      );
    });

    fireEvent.click(screen.getByRole("link", { name: "Audit Log" }));
    expect(
      await screen.findByText("Webhook events flagged for review"),
    ).toBeTruthy();
    expect(
      await screen.findByText("SYNC_ACCOUNT_REFERENCE_MISMATCH"),
    ).toBeTruthy();
    expect(screen.getByText("MNFY-REFERENCE")).toBeTruthy();
    expect(screen.queryByText("not-shown")).toBeNull();
  });
});
