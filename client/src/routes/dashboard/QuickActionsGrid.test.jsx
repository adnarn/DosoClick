import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import QuickActionsGrid from "@/routes/dashboard/QuickActionsGrid";

beforeEach(() => {
  vi.stubEnv("VITE_ENABLE_NIMC_SERVICES", "false");
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

const renderGrid = (user) => {
  render(
    <MemoryRouter>
      <QuickActionsGrid user={user} />
    </MemoryRouter>,
  );
};

describe("QuickActionsGrid", () => {
  it("renders enabled services for a superadmin grouped by category", () => {
    renderGrid({ role: "superadmin" });

    expect(
      screen.getByRole("heading", { name: "Quick actions" }),
    ).toBeTruthy();

    [
      "Identity Verification",
      "WAEC",
      "NECO",
      "NBAIS",
      "JAMB",
      "NYSC",
      "Data",
      "Account",
    ].forEach((label) => {
      expect(screen.getByRole("heading", { name: label })).toBeTruthy();
    });

    expect(screen.queryByRole("heading", { name: "NIMC Services" })).toBeNull();
    expect(screen.getByRole("link", { name: "NIN Verification" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Data Services" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Wallet" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Result Check" })).toHaveLength(
      3,
    );
  });

  it("uses the responsive 2/3/5 column grid layout", () => {
    renderGrid({ role: "superadmin" });

    const grid = screen
      .getByRole("link", { name: "NIN Verification" })
      .closest("div.grid");

    expect(grid.className).toContain("grid-cols-2");
    expect(grid.className).toContain("md:grid-cols-3");
    expect(grid.className).toContain("xl:grid-cols-5");
  });

  it("shows NIMC services when the flag is enabled", () => {
    vi.stubEnv("VITE_ENABLE_NIMC_SERVICES", "true");
    renderGrid({ role: "superadmin" });

    expect(
      screen.getByRole("heading", { name: "NIMC Services" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "NIN Personalization" }),
    ).toBeTruthy();
  });

  it("hides Team Management from staff roles", () => {
    renderGrid({ role: "arena_staff", staffRole: "staff" });

    expect(screen.getByRole("link", { name: "NIN Verification" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Wallet" })).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "Team Management" }),
    ).toBeNull();
  });

  it("keeps Team Management visible for managers and owners", () => {
    renderGrid({ role: "arena_manager" });
    expect(
      screen.getByRole("link", { name: "Team Management" }),
    ).toBeTruthy();

    cleanup();
    renderGrid({ role: "arena_owner" });
    expect(
      screen.getByRole("link", { name: "Team Management" }),
    ).toBeTruthy();
  });
});
