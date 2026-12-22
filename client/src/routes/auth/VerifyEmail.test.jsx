import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import ApiContext from "@/contexts/ApiContext";
import { AuthContext } from "@/contexts/AuthContext";
import VerifyEmailPage from "./VerifyEmail";

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const unverifiedUser = {
  id: "user-1",
  name: "Unverified User",
  email: "unverified@example.com",
  role: "user",
  emailVerified: false,
};

const renderPage = ({
  path = "/auth/verify-email",
  authOverrides = {},
  post = vi.fn(),
} = {}) => {
  const auth = {
    currentUser: null,
    initializing: false,
    refreshUser: vi.fn().mockResolvedValue(null),
    updateUser: vi.fn(),
    mockMode: false,
    ...authOverrides,
  };

  render(
    <ApiContext.Provider value={{ post }}>
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/auth/verify-email" element={<VerifyEmailPage />} />
            <Route path="/login" element={<div>Login page</div>} />
            <Route path="/" element={<div>Dashboard page</div>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </ApiContext.Provider>,
  );

  return { auth, post };
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("VerifyEmailPage", () => {
  it("submits the link token, refreshes the verified user, and continues to the dashboard", async () => {
    const refreshUser = vi.fn().mockResolvedValue({
      ...unverifiedUser,
      emailVerified: true,
    });
    const post = vi.fn().mockResolvedValue({
      success: true,
      message: "Email verified.",
    });
    renderPage({
      path: "/auth/verify-email?token=fake-token",
      authOverrides: { currentUser: unverifiedUser, refreshUser },
      post,
    });

    expect(await screen.findByText("Email verified")).toBeTruthy();
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/auth/verify-email",
        { token: "fake-token" },
        { auth: false },
      );
    });
    expect(refreshUser).toHaveBeenCalledTimes(1);

    fireEvent.click(
      screen.getByRole("button", { name: "Continue to dashboard" }),
    );
    expect(await screen.findByText("Dashboard page")).toBeTruthy();
  });

  it("sends a resend request for a logged-in unverified user and starts the cooldown", async () => {
    const post = vi.fn().mockResolvedValue({
      success: true,
      message: "Verification email sent.",
    });
    renderPage({ authOverrides: { currentUser: unverifiedUser }, post });

    expect(
      screen.getByText(
        "We sent a verification link to unverified@example.com.",
      ),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: /Resend verification email/i }),
    );

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith("/auth/resend-verification", {});
    });
    expect(
      await screen.findByText(/another email in 60s/i),
    ).toBeTruthy();
  });

  it("uses the server retry window when resend is rate limited", async () => {
    const post = vi.fn().mockRejectedValue(
      Object.assign(new Error("Please wait a minute."), {
        code: "EMAIL_RESEND_RATE_LIMITED",
        details: { retryAfterSeconds: 42 },
      }),
    );
    renderPage({ authOverrides: { currentUser: unverifiedUser }, post });

    fireEvent.click(
      screen.getByRole("button", { name: /Resend verification email/i }),
    );

    expect(await screen.findByText(/another email in 42s/i)).toBeTruthy();
  });

  it("asks logged-out visitors to log in instead of showing the resend button", () => {
    renderPage();

    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe(
      "/login",
    );
    expect(
      screen.queryByRole("button", { name: /Resend verification email/i }),
    ).toBeNull();
  });
});
