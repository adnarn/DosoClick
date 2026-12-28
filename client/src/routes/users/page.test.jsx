import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  del: vi.fn(),
  currentUser: { role: "admin" },
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ currentUser: mocks.currentUser }),
}));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => mocks,
}));

import UsersPage from "./page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Team Management", () => {
  it("loads staff from the admin users API and renders its user shape", async () => {
    mocks.get.mockResolvedValue({
      success: true,
      users: [
        {
          id: "staff-id",
          name: "Support staff",
          email: "staff@example.test",
          role: "staff",
        },
      ],
    });

    render(<UsersPage />);

    await waitFor(() => {
      expect(mocks.get).toHaveBeenCalledWith("/admin/users?limit=100&role=staff");
    });
    expect(await screen.findByText("staff@example.test")).toBeTruthy();
    expect(screen.getByText("Support staff")).toBeTruthy();
    expect(screen.getByText("Staff")).toBeTruthy();
  });

  it("creates staff through the admin users API", async () => {
    mocks.get.mockResolvedValue({ success: true, users: [] });
    mocks.post.mockResolvedValue({ success: true });

    const { container } = render(<UsersPage />);
    fireEvent.click(screen.getByRole("button", { name: "Add Staff" }));

    fireEvent.change(container.querySelector('input[name="username"]'), {
      target: { value: "New staff" },
    });
    fireEvent.change(container.querySelector('input[name="email"]'), {
      target: { value: "new-staff@example.test" },
    });
    fireEvent.change(container.querySelector('input[name="password"]'), {
      target: { value: "SafePassword987!" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Add Staff" })[1]);

    await waitFor(() => {
      expect(mocks.post).toHaveBeenCalledWith("/admin/users", {
        name: "New staff",
        email: "new-staff@example.test",
        password: "SafePassword987!",
        role: "staff",
      });
    });
  });

  it("updates staff details and password", async () => {
    mocks.get.mockResolvedValue({
      success: true,
      users: [
        {
          id: "staff-id",
          name: "Support staff",
          email: "staff@example.test",
          phone: "08011111111",
          role: "staff",
          status: "active",
        },
      ],
    });
    mocks.patch.mockResolvedValue({ success: true });
    mocks.post.mockResolvedValue({ success: true });

    const { container } = render(<UsersPage />);
    expect(await screen.findByText("staff@example.test")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit Support staff" }));

    fireEvent.change(container.querySelector('input[name="username"]'), {
      target: { value: "Support Lead" },
    });
    fireEvent.change(container.querySelector('input[name="email"]'), {
      target: { value: "lead@example.test" },
    });
    fireEvent.change(container.querySelector('input[name="phone"]'), {
      target: { value: "08099999999" },
    });
    fireEvent.change(container.querySelector('input[name="password"]'), {
      target: { value: "NewPassword123!" },
    });
    fireEvent.change(container.querySelector('select[name="role"]'), {
      target: { value: "admin" },
    });
    fireEvent.change(container.querySelector('select[name="status"]'), {
      target: { value: "suspended" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(mocks.patch).toHaveBeenCalledWith("/admin/users/staff-id", {
        name: "Support Lead",
        email: "lead@example.test",
        phone: "08099999999",
        role: "admin",
        status: "suspended",
      });
      expect(mocks.post).toHaveBeenCalledWith(
        "/admin/users/staff-id/password",
        { password: "NewPassword123!" },
      );
    });
  });

  it("deletes staff only after confirmation", async () => {
    mocks.get.mockResolvedValue({
      success: true,
      users: [
        {
          id: "staff-id",
          name: "Support staff",
          email: "staff@example.test",
          role: "staff",
          status: "active",
        },
      ],
    });
    mocks.del.mockResolvedValue({ success: true, deleted: true });

    render(<UsersPage />);
    expect(await screen.findByText("staff@example.test")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete Support staff" }));
    expect(mocks.del).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => {
      expect(mocks.del).toHaveBeenCalledWith("/admin/users/staff-id");
    });
  });
});
