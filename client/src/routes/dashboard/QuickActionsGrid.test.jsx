import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import QuickActionsGrid from "@/routes/dashboard/QuickActionsGrid";
import { services } from "@/config/services";
import {
  resetServiceAvailability,
  setServiceAvailability,
} from "@/config/serviceAvailability";

beforeEach(() => {
  resetServiceAvailability();
});

afterEach(() => {
  cleanup();
  resetServiceAvailability();
});

const renderGrid = (user) => {
  render(
    <MemoryRouter>
      <QuickActionsGrid user={user} />
    </MemoryRouter>,
  );
};

describe("QuickActionsGrid", () => {
  it("renders enabled services for an admin grouped by category", () => {
    renderGrid({ role: "admin" });

    expect(
      screen.getByRole("heading", { name: "Quick actions" }),
    ).toBeTruthy();

    [
      "Verification",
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
    expect(screen.getByRole("link", { name: "NIN Verification V1" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "NIN Verification V2" })).toBeNull();
    expect(screen.queryByRole("link", { name: "BVN Retrieval by Phone Number" })).toBeNull();
    expect(screen.getByRole("link", { name: "Data Services" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Wallet" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Result Check" })).toHaveLength(
      3,
    );
  });

  it("uses the responsive 2/3/5 column grid layout", () => {
    renderGrid({ role: "admin" });

    const grid = screen
      .getByRole("link", { name: "NIN Verification V1" })
      .closest("div.grid");

    expect(grid.className).toContain("grid-cols-2");
    expect(grid.className).toContain("md:grid-cols-3");
    expect(grid.className).toContain("xl:grid-cols-5");
  });

  it("shows only the NIMC services enabled by the server", () => {
    setServiceAvailability([
      { id: "nimc-nin-personalization", enabled: true, disabledReason: null },
    ]);
    renderGrid({ role: "admin" });

    expect(
      screen.getByRole("heading", { name: "NIMC Services" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "NIN Personalization" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "NIN Validation" }),
    ).toBeNull();
  });

  it("shows all NIMC services when the server enables each of them", () => {
    setServiceAvailability(
      services
        .filter((service) => service.category === "nimc")
        .map((service) => ({ id: service.id, enabled: true })),
    );
    renderGrid({ role: "admin" });

    expect(
      screen.getByRole("heading", { name: "NIMC Services" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "NIN Personalization" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "NIN Validation" }),
    ).toBeTruthy();
  });

  it("hides Team Management from user roles", () => {
    renderGrid({ role: "user" });

    expect(screen.getByRole("link", { name: "NIN Verification V1" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Wallet" })).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "Team Management" }),
    ).toBeNull();
  });

  it("keeps Team Management visible for staff and admins", () => {
    renderGrid({ role: "staff" });
    expect(
      screen.getByRole("link", { name: "Team Management" }),
    ).toBeTruthy();

    cleanup();
    renderGrid({ role: "admin" });
    expect(
      screen.getByRole("link", { name: "Team Management" }),
    ).toBeTruthy();
  });
});
