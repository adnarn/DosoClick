import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import QuickActionsGrid from "@/routes/dashboard/QuickActionsGrid";

afterEach(() => {
  cleanup();
});

const renderGrid = (user) => {
  render(
    <MemoryRouter>
      <QuickActionsGrid user={user} />
    </MemoryRouter>,
  );
};

const actionNames = [
  "Identity Verification",
  "Data Bundles",
  "Airtime",
  "Wallet",
  "History",
  "Team Management",
  "Feedback",
];

describe("QuickActionsGrid", () => {
  it("renders all quick actions for a superadmin", () => {
    renderGrid({ role: "superadmin" });

    actionNames.forEach((name) => {
      expect(
        screen.getByRole("link", { name: new RegExp(name, "i") }),
      ).toBeTruthy();
    });
  });

  it("uses the responsive 2/3/5 column grid layout", () => {
    renderGrid({ role: "superadmin" });

    const grid = screen
      .getByRole("link", { name: /identity verification/i })
      .closest("div.grid");

    expect(grid.className).toContain("grid-cols-2");
    expect(grid.className).toContain("md:grid-cols-3");
    expect(grid.className).toContain("xl:grid-cols-5");
  });

  it("hides Team Management from staff roles", () => {
    renderGrid({ role: "arena_staff", staffRole: "staff" });

    expect(
      screen.getByRole("link", { name: /identity verification/i }),
    ).toBeTruthy();
    expect(screen.queryByRole("link", { name: /team management/i })).toBeNull();
  });

  it("keeps Team Management visible for managers and owners", () => {
    renderGrid({ role: "arena_manager" });
    expect(screen.getByRole("link", { name: /team management/i })).toBeTruthy();

    cleanup();
    renderGrid({ role: "arena_owner" });
    expect(screen.getByRole("link", { name: /team management/i })).toBeTruthy();
  });
});
