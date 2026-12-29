import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import StaffQueuePage from "./queue";

const state = vi.hoisted(() => ({ api: null, user: null }));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => state.api,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => state.user,
}));

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
  state.api = null;
  state.user = null;
});

describe("staff PIN completion", () => {
  it("requires typed serial and PIN values instead of a free-text prompt", async () => {
    const request = {
      id: "request-pin",
      serviceId: "catalogue-entry-unavailable",
      resultType: "pin",
      serviceName: "Checker PIN",
      status: "processing",
      amount: 3500,
      currency: "NGN",
      maskedInputs: {
        deliveryEmail: "de**********st",
        deliveryPhone: "08*******78",
      },
      claimedBy: "staff-1",
    };
    const get = vi.fn(async (path) => {
      if (path === "/staff/queue/stats") {
        return { stats: { pending: 0, processing: 1, completed: 0, rejected: 0 } };
      }
      return {
        requests: [request],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      };
    });
    const post = vi.fn().mockResolvedValue({ success: true });
    state.api = { get, post, mockMode: false, apiConfigured: true };
    state.user = { currentUser: { id: "staff-1", role: "staff" } };
    const prompt = vi.spyOn(window, "prompt");

    render(
      <MemoryRouter>
        <StaffQueuePage />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(
        "deliveryEmail: de**********st · deliveryPhone: 08*******78",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Complete" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByLabelText("Serial")).toBeTruthy();
    expect(screen.getByLabelText("PIN").getAttribute("type")).toBe("password");
    expect(screen.queryByLabelText("Completion note")).toBeNull();
    expect(prompt).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Serial"), {
      target: { value: "SERIAL-STAFF-TEST" },
    });
    fireEvent.change(screen.getByLabelText("PIN"), {
      target: { value: "PIN-STAFF-TEST" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Complete request" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/staff/queue/request-pin/complete",
        { result: { serial: "SERIAL-STAFF-TEST", pin: "PIN-STAFF-TEST" } },
        { auth: true },
      );
    });
  });
});
