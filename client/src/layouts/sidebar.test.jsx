import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import ApiContext from "@/contexts/ApiContext";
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
  { collapsed = false, initialEntry = "/", api } = {},
) => {
  const logout = vi.fn();
  const content = (
    <AuthContext.Provider value={{ currentUser: user, logout }}>
      <Sidebar
        collapsed={collapsed}
        onNavigate={vi.fn()}
      />
    </AuthContext.Provider>
  );

  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      {api ? (
        <ApiContext.Provider value={api}>{content}</ApiContext.Provider>
      ) : (
        content
      )}
    </MemoryRouter>,
  );

  return { logout };
};

describe("Sidebar", () => {
  it("shows uppercase category labels and expandable service groups", () => {
    renderSidebar({ role: "user" });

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
      screen.queryByRole("link", { name: "Team Management" }),
    ).toBeNull();
    expect(screen.getByRole("link", { name: "Feedback" })).toBeTruthy();
  });

  it("labels service subgroups as Buy PIN and We do it", () => {
    renderSidebar({ role: "user" });

    fireEvent.click(screen.getByRole("button", { name: "WAEC" }));
    expect(screen.getByText("Buy PIN")).toBeTruthy();
    expect(screen.getByText("We do it")).toBeTruthy();
  });

  it("auto-expands the active group and marks the active item", () => {
    renderSidebar(
      { role: "user" },
      { initialEntry: "/waec/result-check" },
    );

    const resultCheck = screen.getByRole("link", { name: "Result Check" });
    expect(resultCheck.getAttribute("aria-current")).toBe("page");
    expect(resultCheck.className).toContain("bg-accent");

    const waecButton = screen.getByRole("button", { name: "WAEC" });
    expect(waecButton.getAttribute("aria-expanded")).toBe("true");
  });

  it("remembers which categories were left open", () => {
    renderSidebar({ role: "user" });

    fireEvent.click(screen.getByRole("button", { name: "WAEC" }));
    expect(
      screen.getByRole("link", { name: "Result Check" }),
    ).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(SIDEBAR_OPEN_KEY))).toContain(
      "waec",
    );

    cleanup();
    renderSidebar({ role: "user" });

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
    renderSidebar({ role: "user" });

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
    renderSidebar({ role: "user" });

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
    renderSidebar({ role: "user" });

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
    renderSidebar({ role: "user" }, { collapsed: true });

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
    const { logout } = renderSidebar({ role: "admin" });

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("shows only administrative navigation to admins", () => {
    renderSidebar({ role: "admin" });

    [
      "Overview",
      "Requests",
      "Forms",
      "Users",
      "Staff",
      "Wallet & Refunds",
      "Services & Prices",
      "Audit Log",
      "Account",
      "Sign out",
    ].forEach((label) => {
      expect(
        screen.getByRole(label === "Sign out" ? "button" : "link", {
          name: label,
        }),
      ).toBeTruthy();
    });
    expect(screen.queryByLabelText("Search services")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Identity Verification" }),
    ).toBeNull();
    expect(
      screen.queryByRole("link", { name: "NIN Verification" }),
    ).toBeNull();
  });

  it("shows only Queue, Account, and Sign out to staff", () => {
    renderSidebar({ role: "staff" });

    expect(screen.getByRole("link", { name: "Queue" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Account" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(screen.queryByLabelText("Search services")).toBeNull();
    expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull();
    expect(screen.queryByRole("link", { name: "NIN Verification" })).toBeNull();
  });

  it("shows a Programmes group with only open forms to clients", async () => {
    const get = vi.fn(async (path) => {
      expect(path).toBe("/forms");
      return {
        forms: [
          {
            id: "form-open",
            slug: "open-grant",
            title: "Open Grant Application",
            status: "open",
          },
          {
            id: "form-draft",
            slug: "draft-grant",
            title: "Draft Grant Application",
            status: "draft",
          },
          {
            id: "form-closed",
            slug: "closed-grant",
            title: "Closed Grant Application",
            status: "closed",
          },
        ],
      };
    });

    renderSidebar({ role: "user" }, { api: { get } });

    const link = await screen.findByRole("link", {
      name: "Open Grant Application",
    });
    expect(link.getAttribute("href")).toBe("/forms/open-grant");
    expect(screen.getByText("Programmes")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/forms");
    expect(
      screen.queryByRole("link", { name: "Draft Grant Application" }),
    ).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Closed Grant Application" }),
    ).toBeNull();
  });

  it("does not refetch programme forms when only the API context object changes", async () => {
    const get = vi.fn(async () => ({
      forms: [
        {
          id: "form-open",
          slug: "open-grant",
          title: "Open Grant Application",
          status: "open",
        },
      ],
    }));
    const user = { role: "user" };
    const renderTree = (api) => (
      <MemoryRouter initialEntries={["/"]}>
        <ApiContext.Provider value={api}>
          <AuthContext.Provider value={{ currentUser: user, logout: vi.fn() }}>
            <Sidebar collapsed={false} onNavigate={vi.fn()} />
          </AuthContext.Provider>
        </ApiContext.Provider>
      </MemoryRouter>
    );

    const { rerender } = render(renderTree({ get, loading: false }));
    expect(
      await screen.findByRole("link", { name: "Open Grant Application" }),
    ).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(1);

    rerender(renderTree({ get, loading: true }));
    rerender(renderTree({ get, loading: false, error: null }));

    await waitFor(() => {
      expect(get).toHaveBeenCalledTimes(1);
    });
  });

  it("does not show programme forms to staff or admins", async () => {
    const get = vi.fn(async () => ({
      forms: [
        {
          id: "form-open",
          slug: "open-grant",
          title: "Open Grant Application",
          status: "open",
        },
      ],
    }));

    renderSidebar({ role: "staff" }, { api: { get } });
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Queue" })).toBeTruthy();
    });
    expect(screen.queryByText("Programmes")).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Open Grant Application" }),
    ).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
});
