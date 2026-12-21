import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { AuthContext } from "@/contexts/AuthContext";
import { BottomNav } from "./BottomNav";

vi.mock("@/hooks/use-theme", () => ({
  useTheme: () => ({ theme: "dark", setTheme: vi.fn() }),
}));

const renderBottomNav = (role) => {
  const logout = vi.fn();
  render(
    <MemoryRouter>
      <AuthContext.Provider
        value={{
          currentUser: { id: `${role}-1`, role, name: "Test User" },
          logout,
        }}
      >
        <BottomNav />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return { logout };
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("role-based mobile navigation", () => {
  it("shows all admin destinations and sign out", () => {
    const { logout } = renderBottomNav("admin");

    ["Overview", "Requests", "Users", "Staff"].forEach((label) => {
      expect(screen.getByRole("link", { name: label })).toBeTruthy();
    });
    expect(screen.queryByRole("link", { name: "Home" })).toBeNull();
    expect(screen.queryByText("NIN Verification")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "More navigation options" }));
    ["Wallet & Refunds", "Services & Prices", "Audit Log", "Account"].forEach(
      (label) => {
        expect(screen.getByRole("link", { name: new RegExp(label) })).toBeTruthy();
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("shows only Queue, Account, and Sign out to staff", () => {
    const { logout } = renderBottomNav("staff");

    expect(screen.getByRole("link", { name: "Queue" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Home" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More navigation options" }));
    expect(screen.getByRole("link", { name: /Account/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(screen.queryByText("NIN Verification")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
