import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import ApiContext from "@/contexts/ApiContext";
import ServiceHistoryTable from "@/components/ServiceHistoryTable";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const renderTable = (api) =>
  render(
    <ApiContext.Provider value={api}>
      <ServiceHistoryTable serviceId="nin-verification" />
    </ApiContext.Provider>,
  );

const makeApi = (get) => ({
  get,
  loading: false,
  error: null,
  mockMode: false,
  apiConfigured: true,
  post: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
});

describe("ServiceHistoryTable", () => {
  it("loads masked request details and displays the requested columns", async () => {
    const api = makeApi(
      vi.fn().mockResolvedValue({
        requests: [
          {
            reference: "REQ-100",
            serviceName: "NIN Verification",
            status: "refunded",
            maskedInputs: { nin: "12*******01" },
            message: "Provider request failed.",
            refundReference: "REFUND-100",
            price: 1000,
            createdAt: "2026-01-03T10:00:00.000Z",
            updatedAt: "2026-01-03T10:05:00.000Z",
            hasResult: false,
            inputs: { nin: "raw-input-sentinel-from-test" },
          },
        ],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      }),
    );

    renderTable(api);

    await waitFor(() => {
      expect(screen.getByText("REQ-100")).toBeTruthy();
    });

    expect(api.get).toHaveBeenCalledWith(
      "/services/nin-verification/requests?page=1&limit=10",
    );
    [
      "S/N",
      "Reference",
      "Details",
      "Status",
      "Message",
      "Date/Time",
      "Actions",
    ].forEach((heading) => {
      expect(screen.getByRole("columnheader", { name: heading })).toBeTruthy();
    });
    expect(screen.getAllByText("Failed")).toHaveLength(2);
    expect(screen.getByText(/Nin: 12\*{7}01/)).toBeTruthy();
    expect(screen.getByText(/Refund: REFUND-100/)).toBeTruthy();
    expect(screen.getByText("Provider request failed.")).toBeTruthy();
    expect(document.body.textContent).not.toContain(
      "raw-input-sentinel-from-test",
    );
    expect(screen.queryByRole("button", { name: /download/i })).toBeNull();
  });

  it("shows loading, empty, and error states", async () => {
    let resolveRequest;
    const api = makeApi(
      vi.fn(
        () =>
          new Promise((resolve) => {
            resolveRequest = resolve;
          }),
      ),
    );

    renderTable(api);
    expect(screen.getByRole("status").textContent).toContain(
      "Loading service requests",
    );

    resolveRequest({
      requests: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    });
    await waitFor(() => {
      expect(screen.getByText("No service requests yet.")).toBeTruthy();
    });

    cleanup();
    api.get.mockRejectedValueOnce(new Error("Service history unavailable."));
    renderTable(api);
    expect(
      await screen.findByRole("alert"),
    ).toHaveProperty("textContent", "Service history unavailable.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("filters by status, searches references, and paginates", async () => {
    const api = makeApi(
      vi.fn().mockResolvedValue({
        requests: [
          {
            reference: "REF-200",
            serviceName: "NIN Verification",
            status: "refunded",
            maskedInputs: {},
            message: null,
            refundReference: null,
            price: 1000,
            createdAt: "2026-01-03T10:00:00.000Z",
            updatedAt: "2026-01-03T10:00:00.000Z",
            hasResult: false,
          },
        ],
        pagination: { page: 1, limit: 10, total: 20, totalPages: 2 },
      }),
    );

    renderTable(api);
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole("button", { name: "Failed" }));
    await waitFor(() => {
      expect(api.get).toHaveBeenLastCalledWith(
        "/services/nin-verification/requests?page=1&limit=10&status=failed",
      );
    });

    fireEvent.change(screen.getByRole("searchbox", { name: "Search by reference" }), {
      target: { value: "REF-200" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => {
      expect(api.get).toHaveBeenLastCalledWith(
        "/services/nin-verification/requests?page=1&limit=10&status=failed&search=REF-200",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => {
      expect(api.get).toHaveBeenLastCalledWith(
        "/services/nin-verification/requests?page=2&limit=10&status=failed&search=REF-200",
      );
    });
  });

  it("refreshes on an interval and focus, pausing the interval while hidden", async () => {
    vi.useFakeTimers();
    const api = makeApi(
      vi.fn().mockResolvedValue({
        requests: [],
        pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
      }),
    );
    const visibilityDescriptor = Object.getOwnPropertyDescriptor(
      document,
      "visibilityState",
    );

    renderTable(api);
    expect(api.get).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(api.get).toHaveBeenCalledTimes(2);

    act(() => {
      fireEvent(window, new Event("focus"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.get).toHaveBeenCalledTimes(3);

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
      fireEvent(window, new Event("focus"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(api.get).toHaveBeenCalledTimes(3);

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
      fireEvent(window, new Event("focus"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.get).toHaveBeenCalledTimes(4);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(29_999);
    });
    expect(api.get).toHaveBeenCalledTimes(4);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(api.get).toHaveBeenCalledTimes(5);

    if (visibilityDescriptor) {
      Object.defineProperty(document, "visibilityState", visibilityDescriptor);
    } else {
      delete document.visibilityState;
    }
  });
});
