import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { AuthContext } from "@/contexts/AuthContext";
import { Sidebar, SIDEBAR_OPEN_KEY } from "@/layouts/sidebar";

beforeEach(() => {
  vi.stubEnv("VITE_ENABLE_NIMC_SERVICES", "false");
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllEnvs();
});

const renderSidebar = (
  user,
  { collapsed = false, initialEntry = "/" } = {},
) => {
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
  it("shows uppercase category labels and expandable service groups", () => {
    renderSidebar({ role: "superadmin" });

    expect(screen.getByText("Workspace")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeTruthy();

    const identityButton = screen.getByRole("button", {
      name: "Identity Verification",
    });
    expect(identityButton.textContent).toContain("IDENTITY VERIFICATION");

    [
      "WAEC",
      "NECO",
      "NBAIS",
      "JAMB",
      "NYSC",
      "DATA",
      "NIMC SERVICES",
      "ACCOUNT",
    ].forEach((label) => {
      expect(
        screen.getByRole("button", {
          name: new RegExp(`^${label}$`, "i"),
        }).textContent,
      ).toContain(label);
    });

    fireEvent.click(identityButton);
    expect(
      screen.getByRole("link", { name: "NIN Verification" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "BVN Verification" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Phone Number Verification" }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Account" }));
    expect(screen.getByRole("link", { name: "Wallet" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "History" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Team Management" }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Feedback" })).toBeTruthy();
  });

  it("auto-expands the active group and marks the active item", () => {
    renderSidebar(
      { role: "superadmin" },
      { initialEntry: "/waec/result-check" },
    );

    const resultCheck = screen.getByRole("link", { name: "Result Check" });
    expect(resultCheck.getAttribute("aria-current")).toBe("page");
    expect(resultCheck.className).toContain("bg-accent");

    const waecButton = screen.getByRole("button", { name: "WAEC" });
    expect(waecButton.getAttribute("aria-expanded")).toBe("true");
  });

  it("remembers which categories were left open", () => {
    renderSidebar({ role: "superadmin" });

    fireEvent.click(screen.getByRole("button", { name: "WAEC" }));
    expect(
      screen.getByRole("link", { name: "Result Check" }),
    ).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(SIDEBAR_OPEN_KEY))).toContain(
      "waec",
    );

    cleanup();
    renderSidebar({ role: "superadmin" });

    expect(
      screen.getByRole("link", { name: "Result Check" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "WAEC" }).getAttribute(
        "aria-expanded",
      ),
    ).toBe("true");
  });

  it("filters services from the search box", () => {
    renderSidebar({ role: "superadmin" });

    const search = screen.getByLabelText("Search services");
    fireEvent.change(search, { target: { value: "waec" } });

    expect(
      screen.getByRole("link", { name: "Result Check" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Verification" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "NIN Verification" }),
    ).toBeNull();

    fireEvent.change(search, { target: { value: "not-a-real-service" } });
    expect(screen.getByText("No services found.")).toBeTruthy();
  });

  it("renders NIMC services disabled with a licence badge when the flag is off", () => {
    renderSidebar({ role: "superadmin" });

    fireEvent.click(
      screen.getByRole("button", { name: "NIMC Services" }),
    );

    expect(screen.getAllByText("Requires NIMC licence")).toHaveLength(4);
    expect(
      screen.queryByRole("link", { name: "NIN Validation" }),
    ).toBeNull();

    const disabledItem = screen.getByRole("button", {
      name: /NIN Validation/,
    });
    expect(disabledItem.disabled).toBe(true);
  });

  it("hides Team Management from roles that cannot manage a team", () => {
    renderSidebar({ role: "arena_staff", staffRole: "staff" });

    expect(screen.getByRole("link", { name: "Dashboard" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Account" }));

    expect(screen.getByRole("link", { name: "Wallet" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "History" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Feedback" })).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "Team Management" }),
    ).toBeNull();
  });

  it("shows tooltips on the collapsed rail", () => {
    renderSidebar({ role: "superadmin" }, { collapsed: true });

    const dashboard = screen.getByRole("link", { name: "Dashboard" });
    expect(dashboard.getAttribute("title")).toBe("Dashboard");

    const ninLink = screen.getByRole("link", {
      name: "NIN Verification",
    });
    expect(ninLink.getAttribute("title")).toBe("NIN Verification");

    const disabledItem = screen.getByRole("button", {
      name: "NIN Validation",
    });
    expect(disabledItem.disabled).toBe(true);
    expect(disabledItem.getAttribute("title")).toContain(
      "Requires NIMC licence",
    );
  });

  it("pins a Sign out button that calls logout", () => {
    const { logout } = renderSidebar({ role: "superadmin" });

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
