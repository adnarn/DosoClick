import { describe, it, expect } from "vitest";
import { canAccessLink, filterNavbarLinks, getHeaderAccess } from "@/utils/access";
import { navbarLinks } from "@/constants";

const visiblePaths = (user) =>
  filterNavbarLinks(navbarLinks, user).flatMap((group) =>
    group.links.map((link) => link.path),
  );

describe("role-gated navigation", () => {
  it("shows superadmin-only sections to superadmins and hides them from others", () => {
    const superadminPaths = visiblePaths({ role: "superadmin" });
    expect(superadminPaths).toContain("/transactions");
    expect(superadminPaths).toContain("/managers-list");
    expect(superadminPaths).toContain("/saved-passwords");
    expect(superadminPaths).toContain("/settings");
    expect(superadminPaths).toContain("/notifications");

    const managerPaths = visiblePaths({ role: "arena_manager" });
    expect(managerPaths).not.toContain("/transactions");
    expect(managerPaths).not.toContain("/saved-passwords");
    expect(managerPaths).not.toContain("/managers-list");
    expect(managerPaths).not.toContain("/create-manager-arena");
  });

  it("gates manager and owner sections appropriately", () => {
    const ownerPaths = visiblePaths({ role: "arena_owner" });
    expect(ownerPaths).toContain("/reports");
    expect(ownerPaths).toContain("/profile");
    expect(ownerPaths).not.toContain("/settings");
    expect(ownerPaths).not.toContain("/users");

    const managerPaths = visiblePaths({ role: "arena_manager" });
    expect(managerPaths).toContain("/settings");
    expect(managerPaths).toContain("/users");
    expect(managerPaths).toContain("/reports");
  });

  it("applies staffRole rules to arena_staff links", () => {
    const managerStaff = { role: "arena_staff", staffRole: "manager" };
    expect(visiblePaths(managerStaff)).toContain("/");
    expect(visiblePaths(managerStaff)).not.toContain("/users");
    expect(visiblePaths(managerStaff)).not.toContain("/settings");

    const cashier = { role: "arena_staff", staffRole: "cashier" };
    const cashierPaths = visiblePaths(cashier);
    expect(cashierPaths).toContain("/");
    expect(cashierPaths).not.toContain("/users");
    expect(cashierPaths).not.toContain("/settings");
  });

  it("rejects missing users or malformed links", () => {
    expect(canAccessLink({ roles: ["superadmin"] }, null)).toBe(false);
    expect(canAccessLink(null, { role: "superadmin" })).toBe(false);
    expect(canAccessLink({ roles: ["superadmin"] }, { role: "arena_owner" })).toBe(false);
  });
});

describe("header link access rules", () => {
  it("keeps the shared header access helper behaviour", () => {
    expect(getHeaderAccess({ role: "arena_owner" }).canAccessWallet).toBe(true);
    expect(getHeaderAccess({ role: "arena_manager" }).canAccessWallet).toBe(true);
    expect(
      getHeaderAccess({ role: "arena_staff", staffRole: "cashier" }).canAccessWallet,
    ).toBe(true);
    expect(
      getHeaderAccess({ role: "arena_staff", staffRole: "booking_staff" }).canAccessWallet,
    ).toBe(false);
    expect(getHeaderAccess({ role: "superadmin" }).canAccessWallet).toBe(false);
    expect(getHeaderAccess(null).canAccessWallet).toBe(false);
  });

  it("mirrors the settings route guard", () => {
    expect(getHeaderAccess({ role: "arena_manager" }).canAccessSettings).toBe(true);
    expect(getHeaderAccess({ role: "superadmin" }).canAccessSettings).toBe(true);
    expect(getHeaderAccess({ role: "arena_owner" }).canAccessSettings).toBe(false);
    expect(
      getHeaderAccess({ role: "arena_staff", staffRole: "manager" }).canAccessSettings,
    ).toBe(false);
    expect(getHeaderAccess(null).canAccessSettings).toBe(false);
  });
});
