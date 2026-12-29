import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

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

  it("lets an admin reveal and copy the full bulk input behind confirmations without changing the masked table", async () => {
    const rawInput = "RAW123456";
    const { api } = setupApi();
    const post = vi.fn(async (endpoint) => {
      if (endpoint === "/admin/bulk-jobs/job-1/reveal-input") {
        return {
          success: true,
          inputKey: "trackingId",
          input: rawInput,
          inputs: { trackingId: rawInput },
          job: makeAdminJob(),
        };
      }
      if (endpoint === "/admin/bulk-jobs/job-1/copy-input") {
        return {
          success: true,
          inputKey: "trackingId",
          input: rawInput,
          inputs: { trackingId: rawInput },
          trackingId: rawInput,
        };
      }
      return { success: true };
    });
    api.post = post;
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    try {
      renderPage(api);
      expect(await screen.findByText("AB***23")).toBeTruthy();
      expect(screen.queryByText(rawInput)).toBeNull();
      expect(
        screen.getByRole("button", { name: "Reveal full input for NIMC-BULK-0001" }),
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Copy full input for NIMC-BULK-0001" }),
      ).toBeTruthy();

      // Cancel reveals nothing and sends no request.
      fireEvent.click(
        screen.getByRole("button", {
          name: "Reveal full input for NIMC-BULK-0001",
        }),
      );
      let dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByRole("heading", { name: "Reveal full input" }),
      ).toBeTruthy();
      expect(
        within(dialog).getByText(/recorded in the audit log and rate limited/i),
      ).toBeTruthy();
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(post).not.toHaveBeenCalled();

      // Confirmed reveal shows the full input in a transient panel.
      fireEvent.click(
        screen.getByRole("button", {
          name: "Reveal full input for NIMC-BULK-0001",
        }),
      );
      dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByText(/Admin input access is recorded in the audit log/i),
      ).toBeTruthy();
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Reveal input" }),
      );
      await waitFor(() => {
        expect(post).toHaveBeenCalledWith(
          "/admin/bulk-jobs/job-1/reveal-input",
          {},
          { auth: true },
        );
      });
      const revealed = await screen.findByRole("region", {
        name: "Revealed full input",
      });
      expect(within(revealed).getByText(rawInput)).toBeTruthy();
      expect(within(revealed).getByText("Tracking ID")).toBeTruthy();
      expect(toast.success).toHaveBeenCalledWith(
        expect.stringMatching(/Full input revealed\. Reveal action was audited/),
      );
      // The table itself stays masked.
      expect(screen.getByText("AB***23")).toBeTruthy();
      expect(screen.getAllByText(rawInput)).toHaveLength(1);
      fireEvent.click(
        within(revealed).getByRole("button", { name: "Hide revealed input" }),
      );
      await waitFor(() =>
        expect(
          screen.queryByRole("region", { name: "Revealed full input" }),
        ).toBeNull(),
      );

      // Confirmed copy writes the full input to the clipboard.
      fireEvent.click(
        screen.getByRole("button", {
          name: "Copy full input for NIMC-BULK-0001",
        }),
      );
      dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByRole("heading", { name: "Copy full input" }),
      ).toBeTruthy();
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Copy input" }),
      );
      await waitFor(() => {
        expect(post).toHaveBeenCalledWith(
          "/admin/bulk-jobs/job-1/copy-input",
          {},
          { auth: true },
        );
      });
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(rawInput));
      expect(toast.success).toHaveBeenCalledWith(
        expect.stringMatching(/Full input copied\. Copy action was audited/),
      );
      expect(screen.queryByText(rawInput)).toBeNull();
      expect(screen.getByText("AB***23")).toBeTruthy();
    } finally {
      delete navigator.clipboard;
    }
  });

  it("shows a retention message for redacted admin bulk jobs and hides full input buttons", async () => {
    const retentionMessage =
      "The tracking ID was redacted by the retention policy and can no longer be revealed.";
    const { api } = setupApi({
      jobs: [
        makeAdminJob({
          id: "job-redacted",
          reference: "NIMC-BULK-REDACTED",
          inputMasked: "[REDACTED]",
          maskedInput: "[REDACTED]",
          trackingIdMasked: "[REDACTED]",
          maskedTrackingId: "[REDACTED]",
          maskedInputs: { trackingId: "[REDACTED]" },
          inputRedacted: true,
          resultRedacted: true,
          retentionRedacted: true,
          redactedByRetention: true,
          retention: {
            redacted: true,
            inputRedacted: true,
            resultRedacted: true,
            message: retentionMessage,
          },
        }),
      ],
    });
    renderPage(api);
    expect(await screen.findByText(retentionMessage)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reveal full input/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Copy full input/ })).toBeNull();
  });

  it("surfaces retention and rate-limit errors from admin full input access", async () => {
    const retentionMessage =
      "The tracking ID was redacted by the retention policy and can no longer be revealed.";
    const { api } = setupApi();
    api.post = vi.fn(async () => {
      const error = new Error(retentionMessage);
      error.status = 409;
      error.code = "REDACTED_BY_RETENTION";
      throw error;
    });
    renderPage(api);
    await screen.findByText("AB***23");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Copy full input for NIMC-BULK-0001",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy input" }));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      retentionMessage,
    );
    expect(toast.error).toHaveBeenCalledWith(retentionMessage);
  });
});
