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
});
