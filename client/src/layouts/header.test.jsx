import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { Header } from "./header";

const state = vi.hoisted(() => ({ api: null, user: null }));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => state.api,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => state.user,
}));

vi.mock("@/components/ThemeToggle", () => ({ default: () => null }));
vi.mock("@/components/WalletBalance", () => ({
  default: () => <div>Customer wallet balance</div>,
}));

const notification = {
  id: "notification-1",
  type: "completed",
  title: "Request completed",
  body: "NIN Verification - nin: 12*******01",
  requestId: "request-1",
  serviceId: "nin-verification",
  readAt: null,
  createdAt: "2026-01-05T09:00:00.000Z",
};

const visibilityStateDescriptor = Object.getOwnPropertyDescriptor(
  document,
  "visibilityState",
);

const setVisibility = (value) => {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value,
  });
};

const renderHeader = () =>
  render(
    <MemoryRouter>
      <Header collapsed={false} setCollapsed={vi.fn()} />
    </MemoryRouter>,
  );

afterEach(() => {
  vi.useRealTimers();
  if (visibilityStateDescriptor) {
    Object.defineProperty(document, "visibilityState", visibilityStateDescriptor);
  }
  vi.clearAllMocks();
  state.api = null;
  state.user = null;
});

describe("header notifications", () => {
  it("shows unread count and marks a notification read when opening its service", async () => {
    const get = vi.fn().mockResolvedValue({
      notifications: [notification],
      unreadCount: 1,
    });
    const post = vi.fn().mockResolvedValue({
      notification: { ...notification, readAt: "2026-01-05T10:00:00.000Z" },
    });
    state.api = { get, post };
    state.user = { currentUser: { id: "user-1", role: "user" }, mockMode: false };

    renderHeader();

    expect(await screen.findByLabelText("1 unread notifications")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    const serviceLink = screen.getByRole("link", { name: /Request completed/ });
    expect(serviceLink.getAttribute("href")).toBe("/verification/nin");
    fireEvent.click(serviceLink);

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith("/notifications/notification-1/read", {});
      expect(
        screen.queryByLabelText("1 unread notifications"),
      ).toBeNull();
    });
  });

  it("marks all notifications read from the dropdown", async () => {
    const get = vi.fn().mockResolvedValue({
      notifications: [notification],
      unreadCount: 1,
    });
    const post = vi.fn().mockResolvedValue({ success: true });
    state.api = { get, post };
    state.user = { currentUser: { id: "user-1", role: "user" }, mockMode: false };

    renderHeader();
    await screen.findByLabelText("1 unread notifications");
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith("/notifications/read-all", {});
      expect(screen.queryByLabelText("1 unread notifications")).toBeNull();
    });
  });

  it.each(["admin", "staff"])(
    "does not show the customer wallet balance to %s",
    async (role) => {
      const get = vi.fn().mockResolvedValue({
        notifications: [],
        unreadCount: 0,
      });
      state.api = {
        get,
        post: vi.fn(),
      };
      state.user = { currentUser: { id: `${role}-1`, role }, mockMode: false };

      renderHeader();

      expect(screen.queryByText("Customer wallet balance")).toBeNull();
      await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    },
  );

  it("shows the customer wallet balance to users", async () => {
    const get = vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0 });
    state.api = {
      get,
      post: vi.fn(),
    };
    state.user = { currentUser: { id: "user-1", role: "user" }, mockMode: false };

    renderHeader();

    expect(screen.getByText("Customer wallet balance")).toBeTruthy();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  });

  it("polls every minute only while visible and refreshes on focus", async () => {
    vi.useFakeTimers();
    setVisibility("visible");
    const get = vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0 });
    state.api = { get, post: vi.fn() };
    state.user = { currentUser: { id: "user-1", role: "user" }, mockMode: false };

    renderHeader();
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(get).toHaveBeenCalledTimes(2);

    setVisibility("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(get).toHaveBeenCalledTimes(2);

    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(3);

    window.dispatchEvent(new Event("focus"));
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(4);
  });
});
