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
import BulkJobPage from "./BulkJobPage";

const VALIDATION = getServiceById("nimc-nin-validation");
const IPE = getServiceById("nimc-ipe-clearance");
const PERSONALIZATION = getServiceById("nimc-nin-personalization");

const enableService = (service) =>
  setServiceAvailability([
    {
      id: service.id,
      enabled: true,
      price: service.costPrice,
      bulk: {
        enabled: true,
        maxIdsPerSubmission: 100,
        slipFee: 0,
        requiresSlip: service.bulk?.requiresSlip,
        requiresDateOfBirth: service.bulk?.requiresDateOfBirth,
        requiresMessage: service.bulk?.requiresMessage,
      },
    },
  ]);

const renderPage = ({ service, get, post }) =>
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

const listResponse = ({ jobs = [], stats = {} } = {}) => ({
  success: true,
  jobs,
  stats: {
    total: jobs.length,
    pending: 0,
    inProgress: 0,
    processing: 0,
    completed: jobs.filter((job) => job.status === "completed").length,
    successful: jobs.filter((job) => job.status === "completed").length,
    failed: 0,
    successRate: 0,
    lastValidationAt: null,
    ...stats,
  },
  pagination: {
    page: 1,
    limit: 10,
    total: jobs.length,
    totalPages: jobs.length ? 1 : 0,
  },
});

const validationJob = (overrides = {}) => ({
  id: "val-job-1",
  serviceId: VALIDATION.id,
  serviceName: VALIDATION.name,
  status: "completed",
  reference: "SRV-VAL-1",
  inputKey: "nin",
  inputMasked: "12*******01",
  maskedInput: "12*******01",
  ninMasked: "12*******01",
  maskedInputs: { nin: "12*******01" },
  amount: 1000,
  currency: "NGN",
  result: {
    dateOfBirth: "19******14",
    message: "Record validated.",
  },
  rejectionReason: null,
  slipAvailable: true,
  hasSlip: true,
  slipFee: 0,
  slipFeeCharged: false,
  inputRedacted: false,
  resultRedacted: false,
  retentionRedacted: false,
  redactedByRetention: false,
  retention: {
    redacted: false,
    inputRedacted: false,
    resultRedacted: false,
    message: null,
  },
  completedAt: "2026-12-02T10:00:00.000Z",
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
  ...overrides,
});

const personalizationJob = (overrides = {}) => ({
  id: "per-job-1",
  serviceId: PERSONALIZATION.id,
  serviceName: PERSONALIZATION.name,
  status: "completed",
  reference: "SRV-PER-1",
  inputKey: "trackingId",
  inputMasked: "TR******45",
  maskedInput: "TR******45",
  trackingIdMasked: "TR******45",
  maskedTrackingId: "TR******45",
  maskedInputs: { trackingId: "TR******45" },
  amount: 5000,
  currency: "NGN",
  result: {
    name: "Ow**** Test",
    nin: "12*******01",
    message: "Official slip ready.",
  },
  rejectionReason: null,
  slipAvailable: true,
  hasSlip: true,
  slipFee: 0,
  slipFeeCharged: false,
  inputRedacted: false,
  resultRedacted: false,
  retentionRedacted: false,
  redactedByRetention: false,
  retention: {
    redacted: false,
    inputRedacted: false,
    resultRedacted: false,
    message: null,
  },
  completedAt: "2026-12-02T10:00:00.000Z",
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
  ...overrides,
});

const ipeJob = (overrides = {}) => ({
  id: "ipe-job-1",
  serviceId: IPE.id,
  serviceName: IPE.name,
  status: "completed",
  reference: "SRV-IPE-1",
  inputKey: "input",
  inputMasked: "IP************AB",
  maskedInput: "IP************AB",
  maskedInputs: { input: "IP************AB" },
  amount: 3000,
  currency: "NGN",
  result: {
    oldTrackingId: "OL*********56",
    nin: "34*******23",
    message: "Clearance issued.",
  },
  rejectionReason: null,
  slipAvailable: false,
  hasSlip: false,
  slipFee: 0,
  slipFeeCharged: false,
  inputRedacted: false,
  resultRedacted: false,
  retentionRedacted: false,
  redactedByRetention: false,
  retention: {
    redacted: false,
    inputRedacted: false,
    resultRedacted: false,
    message: null,
  },
  completedAt: "2026-12-02T10:00:00.000Z",
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
  ...overrides,
});

beforeEach(() => {
  resetServiceAvailability();
});

afterEach(() => {
  cleanup();
  resetServiceAvailability();
  delete navigator.clipboard;
  vi.restoreAllMocks();
});

describe("Bulk job full-value owner access", () => {
  it("reveals, copies full, and exports full results behind confirmations only after the owner confirms", async () => {
    enableService(VALIDATION);
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 5000 };
      if (endpoint.startsWith("/bulk-jobs?")) {
        return listResponse({ jobs: [validationJob()] });
      }
      return {};
    });
    const fullCopyText = "12345678901\t1990-05-14";
    const fullCsv =
      "S/N,NIN,Status,DOB,Message,Date / time\r\n1,12345678901,Completed,1990-05-14,Record validated.,2026-12-02T10:00:00.000Z";
    const post = vi.fn(async (endpoint) => {
      if (endpoint === "/bulk-jobs/val-job-1/reveal") {
        return {
          success: true,
          inputKey: "nin",
          input: "12345678901",
          result: {
            dateOfBirth: "1990-05-14",
            message: "Record validated.",
            title: "NIN Validation completed",
          },
          fields: ["dateOfBirth"],
        };
      }
      if (endpoint === "/bulk-jobs/val-job-1/copy-successful-full") {
        return {
          success: true,
          count: 1,
          input: "12345678901",
          dateOfBirth: "1990-05-14",
          text: fullCopyText,
        };
      }
      if (endpoint === "/bulk-jobs/copy-successful-full") {
        return { success: true, count: 1, text: fullCopyText };
      }
      if (endpoint === "/bulk-jobs/export-successful-full") {
        return {
          success: true,
          count: 1,
          csv: fullCsv,
          filename: "nimc-nin-validation-successful-full-2026-12-02.csv",
        };
      }
      return {};
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const createObjectURL = vi.fn(() => "blob:full");
    const revokeObjectURL = vi.fn();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;

    try {
      renderPage({ service: VALIDATION, get, post });
      expect(
        await screen.findByRole("heading", { name: "NIN Validation" }),
      ).toBeTruthy();
      expect(await screen.findByText("12*******01")).toBeTruthy();
      // Default list remains masked.
      expect(screen.queryByText("12345678901")).toBeNull();
      expect(screen.queryByText("1990-05-14")).toBeNull();

      // The masked Copy successful button stays hidden for validation, while
      // full-value actions are clearly available.
      expect(
        screen.queryByRole("button", { name: "Copy successful" }),
      ).toBeNull();
      expect(
        screen.getByRole("button", { name: "Copy successful (full)" }),
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Export full CSV" }),
      ).toBeTruthy();

      // Cancelling a confirmation sends no request.
      fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
      let dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Reveal full result")).toBeTruthy();
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(post).not.toHaveBeenCalled();

      // Confirmed reveal shows raw input and result fields on screen only.
      fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
      dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByText(/recorded in the audit log and rate limited/i),
      ).toBeTruthy();
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Reveal full values" }),
      );
      await waitFor(() => {
        expect(post).toHaveBeenCalledWith(
          "/bulk-jobs/val-job-1/reveal",
          {},
          { auth: true },
        );
      });
      const revealedPanel = await screen.findByRole("region", {
        name: "Revealed full result",
      });
      expect(within(revealedPanel).getByText("12345678901")).toBeTruthy();
      expect(within(revealedPanel).getByText("1990-05-14")).toBeTruthy();
      expect(within(revealedPanel).getByText("Record validated.")).toBeTruthy();
      expect(
        await screen.findByText(
          /Full result revealed\. This access was recorded in the audit log/i,
        ),
      ).toBeTruthy();
      fireEvent.click(
        within(revealedPanel).getByRole("button", {
          name: "Hide revealed values",
        }),
      );
      await waitFor(() =>
        expect(
          screen.queryByRole("region", { name: "Revealed full result" }),
        ).toBeNull(),
      );

      // Per-job full copy.
      fireEvent.click(screen.getByRole("button", { name: "Copy full" }));
      dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByRole("heading", { name: "Copy full result" }),
      ).toBeTruthy();
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Copy full result" }),
      );
      await waitFor(() => {
        expect(post).toHaveBeenCalledWith(
          "/bulk-jobs/val-job-1/copy-successful-full",
          {},
          { auth: true },
        );
      });
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(fullCopyText));
      expect(
        await screen.findByText(
          /Copied the full result for this job\. This access was recorded in the audit log\./i,
        ),
      ).toBeTruthy();

      // Service-level full copy.
      fireEvent.click(
        screen.getByRole("button", { name: "Copy successful (full)" }),
      );
      dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Copy full successful results")).toBeTruthy();
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Copy full values" }),
      );
      await waitFor(() => {
        expect(post).toHaveBeenCalledWith(
          "/bulk-jobs/copy-successful-full",
          { serviceId: VALIDATION.id },
          { auth: true },
        );
      });
      expect(
        await screen.findByText(
          /Copied 1 full successful result\. This access was recorded in the audit log\./i,
        ),
      ).toBeTruthy();

      // Full-value CSV export.
      createObjectURL.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Export full CSV" }));
      dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Export full-value CSV")).toBeTruthy();
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Export full CSV" }),
      );
      await waitFor(() => {
        expect(post).toHaveBeenCalledWith(
          "/bulk-jobs/export-successful-full",
          { serviceId: VALIDATION.id },
          { auth: true },
        );
      });
      expect(
        await screen.findByText(
          /Exported 1 full-value successful job to CSV\. This access was recorded in the audit log\./i,
        ),
      ).toBeTruthy();
      expect(createObjectURL).toHaveBeenCalled();
      expect(createObjectURL.mock.calls[0][0]).toBeInstanceOf(Blob);
      expect(clickSpy).toHaveBeenCalled();
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  }, 15000);

  it("shows the same full-access actions for personalization and IPE completed jobs", async () => {
    enableService(PERSONALIZATION);
    const personalizationGet = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 9000 };
      if (endpoint.startsWith("/bulk-jobs?")) {
        return listResponse({ jobs: [personalizationJob()] });
      }
      return {};
    });
    const personalizationPost = vi.fn(async (endpoint) => {
      if (endpoint === "/bulk-jobs/per-job-1/reveal") {
        return {
          success: true,
          inputKey: "trackingId",
          input: "TRACK12345645",
          result: {
            name: "Owner Testname",
            nin: "12345678901",
            message: "Official slip ready.",
          },
          fields: ["name", "nin"],
        };
      }
      return {};
    });
    const personalizationView = renderPage({
      service: PERSONALIZATION,
      get: personalizationGet,
      post: personalizationPost,
    });
    expect(await screen.findByText("TR******45")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reveal" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy full" })).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Copy successful" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Copy successful (full)" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export full CSV" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Reveal full values" }),
    );
    const revealed = await screen.findByRole("region", {
      name: "Revealed full result",
    });
    expect(within(revealed).getByText("TRACK12345645")).toBeTruthy();
    expect(within(revealed).getByText("Owner Testname")).toBeTruthy();
    expect(within(revealed).getByText("12345678901")).toBeTruthy();
    personalizationView.unmount();

    enableService(IPE);
    const ipeGet = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 9000 };
      if (endpoint.startsWith("/bulk-jobs?")) {
        return listResponse({ jobs: [ipeJob()] });
      }
      return {};
    });
    const ipePost = vi.fn(async () => ({}));
    renderPage({ service: IPE, get: ipeGet, post: ipePost });
    expect(await screen.findByText("IP************AB")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reveal" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy full" })).toBeTruthy();
    // The prior masked Copy successful button remains intact for IPE.
    expect(
      screen.getByRole("button", { name: "Copy successful" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy successful (full)" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export full CSV" })).toBeTruthy();
  });

  it("explains retention-redacted records and surfaces a 409 retention error from full actions", async () => {
    enableService(VALIDATION);
    const retentionMessage =
      "The NIN was redacted by the retention policy and can no longer be revealed.";
    const redactedJob = validationJob({
      id: "val-redacted",
      reference: "SRV-VAL-REDACTED",
      inputMasked: "[REDACTED]",
      maskedInput: "[REDACTED]",
      ninMasked: "[REDACTED]",
      maskedInputs: { nin: "[REDACTED]" },
      result: {
        dateOfBirth: "[REDACTED]",
        message: "Record validated.",
      },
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
    });
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 5000 };
      if (endpoint.startsWith("/bulk-jobs?")) {
        return listResponse({ jobs: [redactedJob] });
      }
      return {};
    });
    const post = vi.fn(async () => {
      const error = new Error(retentionMessage);
      error.status = 409;
      error.code = "REDACTED_BY_RETENTION";
      throw error;
    });

    renderPage({ service: VALIDATION, get, post });
    expect((await screen.findAllByText("[REDACTED]")).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(retentionMessage)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reveal" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy full" })).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "Copy successful (full)" }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Copy full values" }),
    );
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/bulk-jobs/copy-successful-full",
        { serviceId: VALIDATION.id },
        { auth: true },
      );
    });
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      retentionMessage,
    );
    // A retention conflict refreshes the masked list.
    await waitFor(() => {
      expect(
        get.mock.calls.filter(([endpoint]) =>
          String(endpoint).startsWith("/bulk-jobs?"),
        ).length,
      ).toBeGreaterThanOrEqual(2);
    });
  });
});
