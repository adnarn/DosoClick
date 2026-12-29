import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

import { appRoutes } from "./App";

const state = vi.hoisted(() => ({ auth: null }));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => state.auth,
}));

vi.mock("@/routes/layout", async () => {
  const React = await vi.importActual("react");
  const { Outlet } = await vi.importActual("react-router-dom");
  return { default: () => React.createElement(Outlet) };
});

vi.mock("@/routes/dashboard/page", () => ({
  default: () => <div>Customer dashboard</div>,
}));

vi.mock("@/routes/staff/queue", () => ({
  default: () => <div>Staff queue</div>,
}));

vi.mock("@/routes/admin/dashboard", async () => {
  const React = await vi.importActual("react");
  const { Outlet } = await vi.importActual("react-router-dom");
  return {
    default: () => React.createElement(Outlet),
    AdminOverviewPage: () => React.createElement("div", null, "Admin overview"),
    AdminRequestsPage: () => null,
    AdminBulkJobsPage: () => null,
    AdminPinStockPage: () => null,
    AdminFormsPage: () => null,
    AdminUsersPage: () => null,
    AdminStaffPage: () => null,
    AdminWalletPage: () => null,
    AdminServicesPage: () => null,
    AdminAuditPage: () => null,
  };
});

const renderAt = (path, role) => {
  state.auth = {
    currentUser: { id: `${role}-1`, role },
    initializing: false,
    initializationError: null,
  };
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
};

afterEach(() => {
  vi.clearAllMocks();
  state.auth = null;
});

describe("role-based landing and route guards", () => {
  it.each([
    ["admin", "/admin", "Admin overview"],
    ["staff", "/staff", "Staff queue"],
    ["user", "/", "Customer dashboard"],
  ])("lands %s at its home route", async (role, expectedPath, pageText) => {
    const router = renderAt("/", role);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(expectedPath);
      expect(screen.getByText(pageText)).toBeTruthy();
    });
  });

  it("redirects a user who opens an admin route to the customer home", async () => {
    const router = renderAt("/admin", "user");

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/");
      expect(screen.getByText("Customer dashboard")).toBeTruthy();
    });
  });

  it("redirects staff who open an admin route to the staff home", async () => {
    const router = renderAt("/admin", "staff");

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/staff");
      expect(screen.getByText("Staff queue")).toBeTruthy();
    });
  });
});
