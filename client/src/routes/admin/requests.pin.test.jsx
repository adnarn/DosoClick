import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import AdminRequestsPage from "./requests";

const state = vi.hoisted(() => ({
  api: null,
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => state.api,
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: state.success,
    error: state.error,
  },
}));

const makePinRequest = (status) => ({
  id: "request-pin",
  reference: "PIN-REF-1",
  serviceId: "waec-checker-pin",
  resultType: "pin",
  serviceName: "Checker PIN",
  userName: "Test User",
  userEmail: "owner@example.test",
  status,
  maskedInputs: {
    deliveryEmail: "de**********st",
    deliveryPhone: "08*******78",
  },
  price: 3500,
  assignedTo: { id: "staff-1", name: "Staff Member", email: "staff@example.test" },
  message: status === "completed" ? "PIN ready" : null,
  refundReference: null,
  pendingTooLong: false,
  hasResult: status === "completed",
  createdAt: "2026-01-05T09:00:00.000Z",
  updatedAt: "2026-01-05T09:00:00.000Z",
});

const renderPage = (request, post = vi.fn().mockResolvedValue({ success: true })) => {
  const get = vi.fn(async (path) => {
    if (path.startsWith("/admin/requests?")) {
      return {
        requests: [request],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      };
    }
    if (path === `/admin/requests/${request.id}`) {
      return { request, timeline: [] };
    }
    if (path === "/admin/users?limit=100&role=staff") {
      return { users: [{ id: "staff-1", name: "Staff Member", email: "staff@example.test" }] };
    }
    if (path === `/requests/${request.id}/pin`) {
      return { success: true, pin: "ADMIN-PIN-TEST", serial: "ADMIN-SERIAL" };
    }
    throw new Error(`Unexpected API path: ${path}`);
  });
  state.api = { get, post, apiConfigured: true, mockMode: false };
  render(
    <MemoryRouter>
      <AdminRequestsPage />
    </MemoryRouter>,
  );
  return { get, post };
};

const openDetails = async () => {
  fireEvent.click(await screen.findByRole("row", { name: /PIN-REF-1/ }));
  return screen.findByRole("dialog", { name: "Request details" });
};

afterEach(() => {
  vi.clearAllMocks();
  state.api = null;
});

describe("admin PIN request details", () => {
  it("requires serial and PIN fields for completion without free text or uploads", async () => {
    const request = {
      ...makePinRequest("processing"),
      serviceId: "catalogue-entry-unavailable",
    };
    const { post } = renderPage(request);
    await openDetails();

    fireEvent.click(screen.getByRole("button", { name: "Mark completed" }));
    expect(await screen.findByLabelText("Serial")).toBeTruthy();
    expect(screen.getByLabelText("PIN").getAttribute("type")).toBe("password");
    expect(screen.queryByLabelText("Completion note")).toBeNull();
    expect(screen.queryByLabelText("Completion attachment")).toBeNull();

    fireEvent.change(screen.getByLabelText("Serial"), {
      target: { value: "SERIAL-INPUT-TEST" },
    });
    fireEvent.change(screen.getByLabelText("PIN"), {
      target: { value: "PIN-INPUT-TEST" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit completion" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/staff/queue/request-pin/complete",
        { result: { serial: "SERIAL-INPUT-TEST", pin: "PIN-INPUT-TEST" } },
        { auth: true },
      );
    });
  });

  it("offers the audited reveal flow for completed PIN requests", async () => {
    const { get } = renderPage(makePinRequest("completed"));
    await openDetails();

    expect(
      screen.getByText(
        "deliveryEmail: de**********st · deliveryPhone: 08*******78",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText("Warning: each PIN works five times on one candidate."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reveal PIN" }));

    expect(await screen.findByText("ADMIN-PIN-TEST")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/requests/request-pin/pin");
  });
});
