import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { AuthContext } from "@/contexts/AuthContext";
import { Sidebar } from "@/layouts/sidebar";

afterEach(() => {
  cleanup();
});

const renderSidebar = (user, { collapsed = false, initialEntry = "/" } = {}) => {
  const logout = vi.fn();

  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthContext.Provider value={{ currentUser: user, logout }}>
        <Sidebar
          collapsed={collapsed}
          onNavigate={vi.fn()}
        />
      </AuthContext.Provider>
    </MemoryRouter>,
  );

  return { logout };
};

describe("Sidebar", () => {
  it("shows the workspace navigation for a superadmin", () => {
    renderSidebar({ role: "superadmin" });

    expect(screen.getByText("Workspace")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Verification" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Data Bundles" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Airtime" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Wallet" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "History" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Team Management" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Feedback" })).toBeTruthy();
  });

  it("marks the current route as the active item", () => {
    renderSidebar({ role: "superadmin" });

    const dashboard = screen.getByRole("link", { name: "Dashboard" });
    expect(dashboard.getAttribute("aria-current")).toBe("page");
    expect(dashboard.className).toContain("bg-accent");
  });

  it("expands Verification to reveal NIN, BVN and Phone", () => {
    renderSidebar({ role: "superadmin" });

    expect(screen.queryByRole("link", { name: "NIN" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Verification" }));

    expect(screen.getByRole("link", { name: "NIN" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "BVN" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Phone" })).toBeTruthy();
  });

  it("hides Team Management from roles that cannot manage a team", () => {
    renderSidebar({ role: "arena_staff", staffRole: "staff" });

    expect(screen.getByRole("link", { name: "Dashboard" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Team Management" })).toBeNull();
  });

  it("pins a Sign out button that calls logout", () => {
    const { logout } = renderSidebar({ role: "superadmin" });

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
