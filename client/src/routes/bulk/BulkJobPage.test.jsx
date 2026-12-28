import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import ApiContext from "@/contexts/ApiContext";
import { getServiceById } from "@/config/services";
import {
  resetServiceAvailability,
  setServiceAvailability,
} from "@/config/serviceAvailability";
import BulkJobPage, {
  buildBulkJobsCsv,
  parseTrackingIds,
} from "./BulkJobPage";

const service = getServiceById("nimc-nin-personalization");

const enableService = (overrides = {}) =>
  setServiceAvailability([
    {
      id: service.id,
      enabled: true,
      price: 5000,
      bulk: {
        enabled: true,
        maxIdsPerSubmission: 100,
        trackingIdPattern: "^[A-Za-z0-9]{6,30}$",
        slipFee: 0,
      },
      ...overrides,
    },
  ]);

const makeJob = (overrides = {}) => ({
  id: "job-1",
  serviceId: service.id,
  serviceName: service.name,
  status: "pending",
  reference: "NIMC-BULK-0001",
  trackingIdMasked: "AB***23",
  maskedTrackingId: "AB***23",
  maskedInputs: { trackingId: "AB***23" },
  amount: 5000,
  currency: "NGN",
  slipAvailable: false,
  hasSlip: false,
  slipFee: 0,
  slipFeeCharged: false,
  result: null,
  rejectionReason: null,
  message: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  ...overrides,
});

const listResponse = ({
  jobs = [makeJob()],
  page = 1,
  totalPages = 2,
  stats = {},
} = {}) => ({
  success: true,
  jobs,
  stats: {
    total: 5,
    pending: 2,
    inProgress: 1,
    processing: 3,
    completed: 1,
    failed: 1,
    ...stats,
  },
  pagination: {
    page,
    limit: 10,
    total: Math.max(jobs.length, totalPages > 1 ? 12 : jobs.length),
    totalPages,
  },
});

const renderPage = ({ get, post }) =>
  render(
    <ApiContext.Provider
      value={{
        loading: false,
        error: null,
        mockMode: false,
        apiConfigured: true,
        apiBaseUrl: "https://api.example.test/api",
        get,
        post,
        put: vi.fn(),
        patch: vi.fn(),
        del: vi.fn(),
      }}
    >
      <MemoryRouter initialEntries={[service.route]}>
        <BulkJobPage service={service} />
      </MemoryRouter>
    </ApiContext.Provider>,
  );

beforeEach(() => {
  resetServiceAvailability();
});

afterEach(() => {
  cleanup();
  resetServiceAvailability();
  vi.restoreAllMocks();
});

describe("BulkJobPage", () => {
  it("shows a loading state before server availability arrives and makes no wallet or job calls", async () => {
    const get = vi.fn().mockResolvedValue({ services: [] });
    const post = vi.fn();
    renderPage({ get, post });

    expect(screen.getByText("Checking service availability...")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText("Requires NIMC licence")).toBeTruthy();
    });
    expect(get).toHaveBeenCalledWith("/services");
    expect(get).not.toHaveBeenCalledWith("/wallet");
    expect(get.mock.calls.some(([url]) => url.startsWith("/bulk-jobs"))).toBe(
      false,
    );
    expect(post).not.toHaveBeenCalled();
  });

  it("keeps a locked service locked and sends no wallet, job or submit requests", () => {
    setServiceAvailability([
      {
        id: service.id,
        enabled: false,
        disabledReason: "Requires NIMC licence",
      },
    ]);
    const get = vi.fn();
    const post = vi.fn();
    renderPage({ get, post });

    expect(
      screen.getByRole("heading", { name: "NIN Personalization" }),
    ).toBeTruthy();
    expect(screen.getByText("Requires NIMC licence")).toBeTruthy();
    expect(screen.getByText(/No request was sent and no wallet debit/i)).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it("renders summary cards, dedupes pasted IDs, validates limits, and submits once with an idempotency key", async () => {
    enableService();
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 12000 };
      if (endpoint.startsWith("/bulk-jobs?")) return listResponse();
      return {};
    });
    const post = vi.fn(async (endpoint) => {
      if (endpoint === "/bulk-jobs") {
        return {
          success: true,
          count: 2,
          total: 10000,
          balance: 2000,
          jobs: [],
        };
      }
      return {};
    });

    renderPage({ get, post });

    expect(await screen.findByText("AB***23")).toBeTruthy();
    const summary = screen.getByLabelText("Bulk job summary");
    expect(summary.textContent).toContain("Total5");
    expect(summary.textContent).toContain("Processing3");
    expect(summary.textContent).toContain("Includes pending");
    expect(summary.textContent).toContain("Completed1");
    expect(summary.textContent).toContain("Failed1");
    await waitFor(() => {
      expect(screen.getByText(/12,000/)).toBeTruthy();
    });
    expect(get.mock.calls.some(([url]) => url === "/wallet")).toBe(true);
    expect(
      get.mock.calls.some(
        ([url]) =>
          url.startsWith("/bulk-jobs?") &&
          url.includes("serviceId=nimc-nin-personalization") &&
          url.includes("page=1") &&
          url.includes("limit=10") &&
          url.includes("sort=createdAt") &&
          url.includes("order=desc"),
      ),
    ).toBe(true);

    const textarea = screen.getByLabelText("Tracking IDs");

    // Invalid format is blocked before any confirmation or HTTP request.
    fireEvent.change(textarea, { target: { value: "AB, ABC123" } });
    expect(screen.getByText(/Invalid format: 1/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
    expect(screen.getByRole("alert").textContent).toContain(
      "Invalid tracking ID format",
    );
    expect(post).not.toHaveBeenCalled();

    // More than 100 unique IDs is blocked.
    const tooMany = Array.from(
      { length: 101 },
      (_, index) => `ID${String(index).padStart(6, "0")}`,
    ).join("\n");
    fireEvent.change(textarea, { target: { value: tooMany } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
    expect(screen.getByRole("alert").textContent).toContain(
      "Too many tracking IDs",
    );
    expect(post).not.toHaveBeenCalled();

    // Dedupe and total are shown; low balance blocks submission locally.
    fireEvent.change(textarea, {
      target: { value: "ABC123, ABC123\nDEF456\tGHI789" },
    });
    const summaryBox = screen.getByLabelText("Submission summary");
    expect(summaryBox.textContent).toContain("Unique IDs3");
    expect(summaryBox.textContent).toContain("Duplicates removed: 1");
    expect(summaryBox.textContent).toContain("15,000");
    expect(
      screen.getByText(/is lower than this batch total/i),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
    expect(screen.getByRole("alert").textContent).toContain(
      "Insufficient wallet balance",
    );
    expect(post).not.toHaveBeenCalled();

    // Valid batch opens the confirm modal and submits once.
    fireEvent.change(textarea, {
      target: { value: "ABC123, ABC123\nDEF456" },
    });
    expect(summaryBox.textContent).toContain("Unique IDs2");
    expect(summaryBox.textContent).toContain("10,000");
    fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Submit 2 tracking IDs?")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Pay & submit" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledTimes(1);
    });
    const [endpoint, body, options] = post.mock.calls[0];
    expect(endpoint).toBe("/bulk-jobs");
    expect(body).toEqual({
      serviceId: service.id,
      trackingIds: ["ABC123", "DEF456"],
    });
    expect(options).toEqual({ idempotencyKey: expect.any(String) });
    expect(options.idempotencyKey.length).toBeGreaterThan(8);

    expect(
      await screen.findByText(/Submitted 2 tracking IDs for/i),
    ).toBeTruthy();
    expect(textarea.value).toBe("");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await screen.findByText(/2,000/)).toBeTruthy();
  });

  it("shows the server insufficient-balance error, closes the confirm modal, and does not claim success", async () => {
    enableService();
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 50000 };
      if (endpoint.startsWith("/bulk-jobs?")) return listResponse({ jobs: [] });
      return {};
    });
    const post = vi.fn().mockRejectedValue(
      Object.assign(new Error("Insufficient wallet balance."), {
        status: 402,
        code: "INSUFFICIENT_BALANCE",
      }),
    );
    renderPage({ get, post });

    await screen.findByText(/No bulk jobs yet/);
    fireEvent.change(screen.getByLabelText("Tracking IDs"), {
      target: { value: "ABC123, DEF456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Pay & submit" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledTimes(1);
    });
    expect(
      (await screen.findByRole("alert")).textContent,
    ).toContain("Insufficient wallet balance");
    expect(screen.getByRole("link", { name: /Go to wallet/ })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/Submitted 2 tracking IDs/)).toBeNull();
  });

  it("supports exact search, status filter, sorting, pagination and masked CSV export", async () => {
    enableService();
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 50000 };
      if (endpoint.startsWith("/bulk-jobs?")) {
        const params = new URLSearchParams(endpoint.split("?")[1]);
        return listResponse({
          jobs: [makeJob({ status: "completed", hasSlip: true, slipAvailable: true })],
          page: Number(params.get("page")) || 1,
          totalPages: 2,
        });
      }
      return {};
    });
    const post = vi.fn();

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const createObjectURL = vi.fn(() => "blob:mock");
    const revokeObjectURL = vi.fn();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;

    try {
      renderPage({ get, post });
      await screen.findByText("AB***23");

      fireEvent.change(screen.getByLabelText("Search tracking ID or reference"), {
        target: { value: "ABC123" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Search jobs" }));
      await waitFor(() => {
        expect(
          get.mock.calls.some(
            ([url]) =>
              url.startsWith("/bulk-jobs?") &&
              url.includes("search=ABC123") &&
              url.includes("page=1"),
          ),
        ).toBe(true);
      });

      fireEvent.change(screen.getByLabelText("Filter by status"), {
        target: { value: "completed" },
      });
      await waitFor(() => {
        expect(
          get.mock.calls.some(
            ([url]) =>
              url.startsWith("/bulk-jobs?") &&
              url.includes("status=completed") &&
              url.includes("search=ABC123"),
          ),
        ).toBe(true);
      });

      fireEvent.change(screen.getByLabelText("Sort jobs"), {
        target: { value: "amount:desc" },
      });
      await waitFor(() => {
        expect(
          get.mock.calls.some(
            ([url]) =>
              url.startsWith("/bulk-jobs?") &&
              url.includes("sort=amount") &&
              url.includes("order=desc"),
          ),
        ).toBe(true);
      });

      fireEvent.click(screen.getByRole("button", { name: "Next page" }));
      await waitFor(() => {
        expect(
          get.mock.calls.some(
            ([url]) => url.startsWith("/bulk-jobs?") && url.includes("page=2"),
          ),
        ).toBe(true);
      });

      fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
      expect(await screen.findByText(/Exported 1 masked job/)).toBeTruthy();
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      await waitFor(() => {
        expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock");
      });
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });

  it("checks the status of one tracking ID and displays only the masked result", async () => {
    enableService();
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 50000 };
      if (endpoint.startsWith("/bulk-jobs?")) return listResponse({ jobs: [] });
      return {};
    });
    const post = vi
      .fn()
      .mockResolvedValueOnce({
        success: true,
        job: makeJob({
          status: "completed",
          result: {
            name: "Ad***e",
            nin: "12*******01",
            message: "Official slip ready.",
          },
          hasSlip: true,
          slipAvailable: true,
        }),
      })
      .mockRejectedValueOnce(
        Object.assign(new Error("No job was found for that tracking ID."), {
          status: 404,
          code: "JOB_NOT_FOUND",
        }),
      );

    renderPage({ get, post });
    await screen.findByText(/No bulk jobs yet/);

    const input = screen.getByLabelText("Check tracking ID");
    fireEvent.change(input, { target: { value: "ABC123" } });
    fireEvent.click(screen.getByRole("button", { name: "Check status" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/bulk-jobs/check-status",
        { serviceId: service.id, trackingId: "ABC123" },
        { auth: true },
      );
    });
    const result = await screen.findByLabelText("Tracking ID status result");
    expect(result.textContent).toContain("AB***23");
    expect(result.textContent).toContain("Completed");
    expect(result.textContent).toContain("Ad***e");
    expect(result.textContent).toContain("12*******01");
    expect(result.textContent).not.toContain("ABC123");

    fireEvent.change(input, { target: { value: "ZZZ999" } });
    fireEvent.click(screen.getByRole("button", { name: "Check status" }));
    expect(
      (await screen.findByRole("alert")).textContent,
    ).toContain("No job was found for that tracking ID.");
  });

  it("confirms and charges the slip fee once, then opens the signed download URL", async () => {
    enableService();
    const jobs = [
      makeJob({
        id: "job-1",
        status: "completed",
        hasSlip: true,
        slipAvailable: true,
        slipFee: 500,
        slipFeeCharged: false,
        result: { name: "Ad***e", nin: "12*******01" },
      }),
    ];
    let slipCharged = false;
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") {
        return { balance: slipCharged ? 4500 : 5000 };
      }
      if (endpoint.startsWith("/bulk-jobs?")) {
        return listResponse({
          jobs: jobs.map((job) =>
            slipCharged
              ? { ...job, slipFeeCharged: true }
              : job,
          ),
          totalPages: 1,
        });
      }
      return {};
    });
    const post = vi.fn(async (endpoint) => {
      if (endpoint === "/bulk-jobs/job-1/slip-access") {
        slipCharged = true;
        return {
          success: true,
          downloadUrl: "/api/bulk-jobs/job-1/slip-file?exp=123&sig=sig1",
          fee: 500,
          feeChargedNow: true,
          alreadyCharged: false,
          balance: 4500,
        };
      }
      return {};
    });
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);

    renderPage({ get, post });
    const downloadButton = await screen.findByRole("button", {
      name: "Download slip (₦500)",
    });
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(downloadButton);

    expect(post).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Download official slip")).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Pay ₦500 & download" }),
    );

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/bulk-jobs/job-1/slip-access",
        {},
        { auth: true },
      );
    });
    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledWith(
        "https://api.example.test/api/bulk-jobs/job-1/slip-file?exp=123&sig=sig1",
        "_blank",
        "noopener,noreferrer",
      );
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await screen.findByText(/4,500/)).toBeTruthy();
  });

  it("downloads an already-paid slip directly without a second fee prompt", async () => {
    enableService();
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 5000 };
      if (endpoint.startsWith("/bulk-jobs?")) {
        return listResponse({
          jobs: [
            makeJob({
              id: "job-2",
              trackingIdMasked: "CD***56",
              status: "completed",
              hasSlip: true,
              slipAvailable: true,
              slipFee: 500,
              slipFeeCharged: true,
            }),
          ],
          totalPages: 1,
        });
      }
      return {};
    });
    const post = vi.fn().mockResolvedValue({
      success: true,
      downloadUrl: "/api/bulk-jobs/job-2/slip-file?exp=456&sig=sig2",
      fee: 500,
      feeChargedNow: false,
      alreadyCharged: true,
      balance: 5000,
    });
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);

    renderPage({ get, post });
    const button = await screen.findByRole("button", {
      name: "Download slip",
    });
    expect(screen.getByText(/Slip fee ₦500 paid/)).toBeTruthy();

    fireEvent.click(button);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/bulk-jobs/job-2/slip-access",
        {},
        { auth: true },
      );
    });
    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledWith(
        "https://api.example.test/api/bulk-jobs/job-2/slip-file?exp=456&sig=sig2",
        "_blank",
        "noopener,noreferrer",
      );
    });
  });

  it("shows a wallet error when the slip fee cannot be paid and never opens the slip", async () => {
    enableService();
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 100 };
      if (endpoint.startsWith("/bulk-jobs?")) {
        return listResponse({
          jobs: [
            makeJob({
              id: "job-3",
              status: "completed",
              hasSlip: true,
              slipAvailable: true,
              slipFee: 500,
              slipFeeCharged: false,
            }),
          ],
          totalPages: 1,
        });
      }
      return {};
    });
    const post = vi.fn().mockRejectedValue(
      Object.assign(
        new Error("Insufficient wallet balance to pay the slip fee."),
        { status: 402, code: "INSUFFICIENT_BALANCE" },
      ),
    );
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);

    renderPage({ get, post });
    fireEvent.click(
      await screen.findByRole("button", { name: "Download slip (₦500)" }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Pay ₦500 & download" }),
    );

    expect(
      (await screen.findByRole("alert")).textContent,
    ).toContain("Insufficient wallet balance to pay the ₦500 slip fee.");
    expect(openSpy).not.toHaveBeenCalled();
  });
});

describe("BulkJobPage helpers", () => {
  it("parses tracking IDs with commas, spaces, tabs and new lines, removing duplicates", () => {
    const parsed = parseTrackingIds(
      "ABC123, ABC123\nDEF456\tGHI789  ABC123",
      "^[A-Za-z0-9]{6,30}$",
    );
    expect(parsed.uniqueIds).toEqual(["ABC123", "DEF456", "GHI789"]);
    expect(parsed.duplicatesRemoved).toBe(2);
    expect(parsed.invalidIds).toEqual([]);

    const invalid = parseTrackingIds("AB, ABC123, bad-id!", "^[A-Za-z0-9]{6,30}$");
    expect(invalid.uniqueIds).toEqual(["AB", "ABC123", "bad-id!"]);
    expect(invalid.invalidIds).toEqual(["AB", "bad-id!"]);
  });

  it("builds CSV rows using only masked tracking IDs and masked result values", () => {
    const csv = buildBulkJobsCsv(
      [
        makeJob({
          status: "completed",
          hasSlip: true,
          slipAvailable: true,
          slipFee: 500,
          slipFeeCharged: true,
          trackingId: "RAWTRACK999",
          trackingIdMasked: "AB***23",
          result: {
            name: "Ad***e",
            nin: "12*******01",
            message: "Official slip ready.",
          },
        }),
      ],
      "NIN Personalization",
    );

    expect(csv).toContain("AB***23");
    expect(csv).toContain("Ad***e");
    expect(csv).toContain("12*******01");
    expect(csv).toContain("Official slip ready.");
    expect(csv).toContain("Completed");
    expect(csv).not.toContain("RAWTRACK999");
    expect(csv).not.toContain("ABC123");
    expect(csv).not.toContain("Adaeze");
    expect(csv).not.toContain("12345678901");
  });
});
