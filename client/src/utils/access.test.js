import { describe, it, expect } from "vitest";
import {
  canAccessLink,
  filterNavbarLinks,
  getHeaderAccess,
  getRoleHomePath,
} from "@/utils/access";
import { navbarLinks } from "@/constants";

const visiblePaths = (user) =>
  filterNavbarLinks(navbarLinks, user).flatMap((group) =>
    group.links.map((link) => link.path),
  );

describe("role-gated navigation", () => {
  it("shows admin-only sections to admins and hides them from others", () => {
    const adminPaths = visiblePaths({ role: "admin" });
    expect(adminPaths).toContain("/users");
    expect(adminPaths).not.toContain("/transactions");
    expect(adminPaths).not.toContain("/managers-list");
    expect(adminPaths).not.toContain("/saved-passwords");
    expect(adminPaths).toContain("/settings");
    expect(adminPaths).not.toContain("/notifications");

    const staffPaths = visiblePaths({ role: "staff" });
    expect(staffPaths).not.toContain("/transactions");
    expect(staffPaths).not.toContain("/saved-passwords");
    expect(staffPaths).not.toContain("/managers-list");
    expect(staffPaths).not.toContain("/create-manager-arena");
  });

  it("gates staff and user sections appropriately", () => {
    const userPaths = visiblePaths({ role: "user" });
    expect(userPaths).toContain("/");
    expect(userPaths).toContain("/profile");
    expect(userPaths).not.toContain("/reports");
    expect(userPaths).not.toContain("/settings");
    expect(userPaths).not.toContain("/users");

    const staffPaths = visiblePaths({ role: "staff" });
    expect(staffPaths).toContain("/settings");
    expect(staffPaths).toContain("/users");
    expect(staffPaths).toContain("/reports");
  });

  it("rejects missing users or malformed links", () => {
    expect(canAccessLink({ roles: ["admin"] }, null)).toBe(false);
    expect(canAccessLink(null, { role: "admin" })).toBe(false);
    expect(canAccessLink({ roles: ["admin"] }, { role: "user" })).toBe(false);
  });
});

describe("header link access rules", () => {
  it("shows customer wallet access only to users", () => {
    expect(getHeaderAccess({ role: "user" }).canAccessWallet).toBe(true);
    expect(getHeaderAccess({ role: "staff" }).canAccessWallet).toBe(false);
    expect(getHeaderAccess({ role: "admin" }).canAccessWallet).toBe(false);
    expect(getHeaderAccess(null).canAccessWallet).toBe(false);
  });

  it("mirrors the settings route guard", () => {
    expect(getHeaderAccess({ role: "staff" }).canAccessSettings).toBe(true);
    expect(getHeaderAccess({ role: "admin" }).canAccessSettings).toBe(true);
    expect(getHeaderAccess({ role: "user" }).canAccessSettings).toBe(false);
    expect(getHeaderAccess(null).canAccessSettings).toBe(false);
  });
});

describe("role home paths", () => {
  it("routes each known role to its own landing page", () => {
    expect(getRoleHomePath("admin")).toBe("/admin");
    expect(getRoleHomePath("staff")).toBe("/staff");
    expect(getRoleHomePath("user")).toBe("/");
  });
});
