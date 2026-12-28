import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

import LoginPage from "./Login";
import SignupPage from "./Signup";

const state = vi.hoisted(() => ({ auth: null }));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => state.auth,
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const renderAt = (initialPath) => {
  const router = createMemoryRouter(
    [
      { path: "/login", element: <LoginPage /> },
      { path: "/auth/signup", element: <SignupPage /> },
      { path: "/auth/verify-email", element: <div>Verify email page</div> },
      { path: "/", element: <div>Home page</div> },
    ],
    { initialEntries: [initialPath] },
  );
  render(<RouterProvider router={router} />);
  return router;
};

afterEach(() => {
  cleanup();
  state.auth = null;
  vi.clearAllMocks();
});

describe("auth email verification redirects", () => {
  it("sends unverified users to verify-email after login", async () => {
    const login = vi.fn().mockResolvedValue({
      success: true,
      needsEmailVerification: true,
      user: { email: "new@example.com", emailVerified: false },
    });
    state.auth = {
      login,
      loading: false,
      mockMode: false,
      currentUser: null,
      initializing: false,
    };
    const router = renderAt("/login");

    fireEvent.change(screen.getByPlaceholderText("Email"), {
      target: { value: "new@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("Password"), {
      target: { value: "Str0ngPassword!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/auth/verify-email");
      expect(screen.getByText("Verify email page")).toBeTruthy();
    });
    expect(login).toHaveBeenCalledWith({
      email: "new@example.com",
      password: "Str0ngPassword!",
    });
    expect(router.state.location.state).toEqual({ email: "new@example.com" });
  });

  it("redirects an already logged-in unverified user away from login", async () => {
    state.auth = {
      login: vi.fn(),
      loading: false,
      mockMode: false,
      currentUser: {
        email: "new@example.com",
        role: "user",
        emailVerified: false,
      },
      initializing: false,
    };
    const router = renderAt("/login");

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/auth/verify-email");
      expect(screen.getByText("Verify email page")).toBeTruthy();
    });
  });

  it("sends unverified users to verify-email after signup", async () => {
    const register = vi.fn().mockResolvedValue({
      success: true,
      needsEmailVerification: true,
    });
    state.auth = {
      register,
      loading: false,
      mockMode: false,
    };
    const router = renderAt("/auth/signup");

    fireEvent.change(screen.getByPlaceholderText("Full name"), {
      target: { value: "New User" },
    });
    fireEvent.change(screen.getByPlaceholderText("Email address"), {
      target: { value: "new@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("Password"), {
      target: { value: "Str0ngPassword!" },
    });
    fireEvent.change(screen.getByPlaceholderText("Confirm password"), {
      target: { value: "Str0ngPassword!" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/auth/verify-email");
      expect(screen.getByText("Verify email page")).toBeTruthy();
    });
    expect(register).toHaveBeenCalledWith({
      email: "new@example.com",
      password: "Str0ngPassword!",
      name: "New User",
      phone: "",
    });
    expect(router.state.location.state).toEqual({ email: "new@example.com" });
  });
});
