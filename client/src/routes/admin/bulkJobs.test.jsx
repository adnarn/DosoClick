import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import ApiContext from "@/contexts/ApiContext";
import AdminBulkJobsPage from "./bulkJobs";

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const { toast } = await import("react-toastify");

const makeAdminJob = (overrides = {}) => ({
  id: "job-1",
  reference: "NIMC-BULK-0001",
  serviceId: "nimc-nin-personalization",
  serviceName: "NIN Personalization",
  trackingIdMasked: "AB***23",
  maskedTrackingId: "AB***23",
  maskedInputs: { trackingId: "AB***23" },
  userId: "user-1",
  userName: "Ada User",
  userEmail: "ada@example.test",
  status: "completed",
  amount: 5000,
  currency: "NGN",
  hasSlip: true,
  slipAvailable: true,
  slipFee: 250,
  slipFeeCharged: false,
  claimedByName: "Staff One",
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T12:00:00.000Z",
  ...overrides,
});

const setupApi = ({ jobs = [makeAdminJob()], slipFee = 250, totalPages = 2 } = {}) => {
  const get = vi.fn(async (endpoint) => {
    if (endpoint === "/services") {
      return {
        success: true,
        services: [
          {
            id: "nimc-nin-personalization",
            name: "NIN Personalization",
            enabled: true,
            price: 5000,
            bulk: {
              enabled: true,
              maxIdsPerSubmission: 100,
              trackingIdPattern: "^[A-Za-z0-9]{6,30}$",
              slipFee,
            },
          },
        ],
      };
    }
    if (endpoint.startsWith("/admin/bulk-jobs?")) {
      return {
        success: true,
        jobs,
        stats: {
          total: 5,
          pending: 1,
          inProgress: 1,
          processing: 2,
          completed: 2,
          failed: 1,
        },
        pagination: {
          page: 1,
          limit: 10,
          total: 12,
          totalPages,
        },
      };
    }
    return {};
  });
  const post = vi.fn(async (endpoint) => {
    if (endpoint === "/admin/bulk-jobs/slip-fee") {
      return { success: true, serviceId: "nimc-nin-personalization", slipFee: 500 };
    }
    if (endpoint.endsWith("/copy-tracking-id")) {
      return { success: true, trackingId: "ABC123", job: makeAdminJob() };
    }
    return { success: true };
  });
  const api = {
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
  };
  return { get, post, api };
};

const renderPage = (api) =>
  render(
    <ApiContext.Provider value={api}>
      <AdminBulkJobsPage />
    </ApiContext.Provider>,
  );

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("AdminBulkJobsPage", () => {
  it("lists masked bulk jobs with stats, owner info and filters by service, status and search", async () => {
    const { get, api } = setupApi();
    renderPage(api);

    expect(await screen.findByText("AB***23")).toBeTruthy();
    expect(screen.getByText("Ada User")).toBeTruthy();
    expect(screen.getByText("ada@example.test")).toBeTruthy();
    expect(screen.getByText("Official slip uploaded")).toBeTruthy();
    expect(screen.getByText("Fee ₦250 unpaid")).toBeTruthy();

    const summary = screen.getByLabelText("Bulk job summary");
    expect(summary.textContent).toContain("Total5");
    expect(summary.textContent).toContain("Processing2");
    expect(summary.textContent).toContain("Completed2");
    expect(summary.textContent).toContain("Failed1");

    expect(get).toHaveBeenCalledWith("/services");
    expect(
      get.mock.calls.some(
        ([url]) =>
          url.startsWith("/admin/bulk-jobs?") &&
          url.includes("service=nimc-nin-personalization") &&
          url.includes("page=1") &&
          url.includes("limit=10"),
      ),
    ).toBe(true);

    fireEvent.change(screen.getByLabelText("Filter bulk jobs by status"), {
      target: { value: "failed" },
    });
    await waitFor(() => {
      expect(
        get.mock.calls.some(
          ([url]) =>
            url.startsWith("/admin/bulk-jobs?") && url.includes("status=failed"),
        ),
      ).toBe(true);
    });

    fireEvent.change(screen.getByLabelText("Search tracking ID or reference"), {
      target: { value: "ABC123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Search bulk jobs" }));
    await waitFor(() => {
      expect(
        get.mock.calls.some(
          ([url]) =>
            url.startsWith("/admin/bulk-jobs?") &&
            url.includes("search=ABC123") &&
            url.includes("status=failed") &&
            url.includes("page=1"),
        ),
      ).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => {
      expect(
        get.mock.calls.some(
          ([url]) =>
            url.startsWith("/admin/bulk-jobs?") && url.includes("page=2"),
        ),
      ).toBe(true);
    });
  });

  it("copies the decrypted tracking ID after the audited endpoint and never displays it in the table", async () => {
    const { post, api } = setupApi();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    try {
      renderPage(api);
      const copyButton = await screen.findByRole("button", {
        name: "Copy tracking ID for NIMC-BULK-0001",
      });
      fireEvent.click(copyButton);

      await waitFor(() => {
        expect(post).toHaveBeenCalledWith(
          "/admin/bulk-jobs/job-1/copy-tracking-id",
          {},
          { auth: true },
        );
      });
      expect(writeText).toHaveBeenCalledWith("ABC123");
      expect(toast.success).toHaveBeenCalledWith(
        expect.stringMatching(/copied/i),
      );
      expect(toast.success.mock.calls[0][0]).toMatch(/audited/i);
      expect(screen.queryByText("ABC123")).toBeNull();
      expect(screen.getByText("AB***23")).toBeTruthy();
    } finally {
      if (originalClipboard === undefined) {
        delete navigator.clipboard;
      } else {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: originalClipboard,
        });
      }
    }
  });

  it("loads the current slip fee and saves an admin-selected fee", async () => {
    const { get, post, api } = setupApi({ slipFee: 250 });
    renderPage(api);

    const feeInput = await screen.findByLabelText("Slip fee (NGN)");
    await waitFor(() => {
      expect(feeInput.value).toBe("250");
    });

    fireEvent.change(feeInput, { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save slip fee" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/bulk-jobs/slip-fee",
        { serviceId: "nimc-nin-personalization", slipFee: 500 },
        { auth: true },
      );
    });
    await waitFor(() => {
      expect(feeInput.value).toBe("500");
    });
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringMatching(/Slip fee set to.*500/),
    );
    expect(
      get.mock.calls.filter(([url]) => url.startsWith("/admin/bulk-jobs?"))
        .length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("validates the slip fee before saving", async () => {
    const { post, api } = setupApi();
    renderPage(api);
    const feeInput = await screen.findByLabelText("Slip fee (NGN)");
    await waitFor(() => expect(feeInput.value).toBe("250"));

    fireEvent.change(feeInput, { target: { value: "-10" } });
    fireEvent.click(screen.getByRole("button", { name: "Save slip fee" }));

    expect(toast.error).toHaveBeenCalledWith(
      "Enter a valid slip fee (0 or more).",
    );
    expect(post).not.toHaveBeenCalled();
  });
});
