import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { createApiClient } from "@/api/client";
import * as tokenStore from "@/api/tokenStore";
import ProtectedRoute from "./ProtectedRoute";
import { AuthProvider, useAuth } from "./AuthContext";

const apiContextState = vi.hoisted(() => ({ api: null }));

vi.mock("./ApiContext", () => ({
  useApi: () => apiContextState.api,
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const user = {
  id: "restored-user",
  name: "Restored User",
  role: "user",
};

const jsonResponse = (status, data) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const renderApp = (api, { strict = false } = {}) => {
  apiContextState.api = api;
  const app = (
    <MemoryRouter initialEntries={["/private"]}>
      <AuthProvider>
        <Routes>
          <Route
            path="/private"
            element={
              <ProtectedRoute>
                <PrivatePage />
              </ProtectedRoute>
            }
          />
          <Route path="/login" element={<div>Login page</div>} />
          <Route
            path="/auth/verify-email"
            element={<div>Verify email page</div>}
          />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );
  return render(strict ? <StrictMode>{app}</StrictMode> : app);
};

const PrivatePage = () => {
  const { currentUser, logout } = useAuth();
  return (
    <div>
      <span>Private page for {currentUser.name}</span>
      <button type="button" onClick={logout}>
        Sign out
      </button>
    </div>
  );
};

const makeApi = (refreshResponse = jsonResponse(200, {
  success: true,
  user,
  accessToken: "restored-access",
})) => {
  const fetchImpl = vi.fn(async (url) => {
    if (url.endsWith("/auth/refresh")) return refreshResponse;
    if (url.endsWith("/auth/logout")) return jsonResponse(200, { success: true });
    if (url.endsWith("/auth/me")) return jsonResponse(200, { user });
    return jsonResponse(404, { error: { message: "Not found" } });
  });
  return {
    api: createApiClient({
      baseUrl: "/api",
      fetchImpl,
      tokenStore,
    }),
    fetchImpl,
  };
};

afterEach(() => {
  tokenStore.clearTokens();
  localStorage.clear();
  apiContextState.api = null;
  vi.clearAllMocks();
});

describe("AuthContext session restoration", () => {
  it("restores the user and keeps the renewed access token in memory", async () => {
    const { api, fetchImpl } = makeApi();
    renderApp(api);

    expect(screen.getByRole("status").textContent).toContain("Checking session...");
    expect(await screen.findByText("Private page for Restored User")).toBeTruthy();
    expect(tokenStore.getAccessToken()).toBe("restored-access");
    expect(localStorage.length).toBe(0);
    expect(
      fetchImpl.mock.calls.filter(([url]) => url.endsWith("/auth/refresh")),
    ).toHaveLength(1);
  });

  it("keeps verified users on the protected page", async () => {
    const { api } = makeApi(
      jsonResponse(200, {
        success: true,
        user: { ...user, emailVerified: true },
        accessToken: "restored-access",
      }),
    );
    renderApp(api);

    expect(await screen.findByText("Private page for Restored User")).toBeTruthy();
  });

  it("does not block unverified staff accounts from protected pages", async () => {
    const { api } = makeApi(
      jsonResponse(200, {
        success: true,
        user: { ...user, role: "staff", emailVerified: false },
        accessToken: "restored-access",
      }),
    );
    renderApp(api);

    expect(await screen.findByText("Private page for Restored User")).toBeTruthy();
  });

  it("redirects to login when the refresh cookie is rejected", async () => {
    const { api, fetchImpl } = makeApi(
      jsonResponse(401, {
        error: { code: "INVALID_REFRESH_TOKEN", message: "Expired" },
      }),
    );
    renderApp(api);

    expect(await screen.findByText("Login page")).toBeTruthy();
    expect(tokenStore.getAccessToken()).toBeNull();
    expect(
      fetchImpl.mock.calls.filter(([url]) => url.endsWith("/auth/refresh")),
    ).toHaveLength(1);
  });

  it("deduplicates the startup refresh under React StrictMode", async () => {
    let completeRefresh;
    const refreshResponse = new Promise((resolve) => {
      completeRefresh = () => resolve(jsonResponse(200, {
        success: true,
        user,
        accessToken: "restored-access",
      }));
    });
    const { api, fetchImpl } = makeApi(refreshResponse);
    renderApp(api, { strict: true });

    await waitFor(() => {
      expect(
        fetchImpl.mock.calls.filter(([url]) => url.endsWith("/auth/refresh")),
      ).toHaveLength(1);
    });
    completeRefresh();

    expect(await screen.findByText("Private page for Restored User")).toBeTruthy();
    expect(
      fetchImpl.mock.calls.filter(([url]) => url.endsWith("/auth/refresh")),
    ).toHaveLength(1);
  });

  it("redirects unverified users to the verify-email page", async () => {
    const { api } = makeApi(
      jsonResponse(200, {
        success: true,
        user: { ...user, email: "unverified@example.com", emailVerified: false },
        accessToken: "restored-access",
      }),
    );
    renderApp(api);

    expect(await screen.findByText("Verify email page")).toBeTruthy();
    expect(screen.queryByText("Private page for Restored User")).toBeNull();
  });

  it("clears the user and access token on logout", async () => {
    const { api, fetchImpl } = makeApi();
    renderApp(api);

    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("Login page")).toBeTruthy();
    await waitFor(() => expect(tokenStore.getAccessToken()).toBeNull());
    expect(
      fetchImpl.mock.calls.some(([url]) => url.endsWith("/auth/logout")),
    ).toBe(true);
  });

  it("does not redirect to login when refresh fails without a 401", async () => {
    const { api } = makeApi(
      jsonResponse(503, {
        error: { code: "SERVICE_UNAVAILABLE", message: "Try again" },
      }),
    );
    renderApp(api);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Unable to restore your session.",
    );
    expect(screen.queryByText("Login page")).toBeNull();
  });
});
