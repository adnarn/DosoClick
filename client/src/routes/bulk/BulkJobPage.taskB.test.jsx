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

const VALIDATION = getServiceById("nimc-nin-validation");
const IPE = getServiceById("nimc-ipe-clearance");

const enableService = (service, overrides = {}) =>
  setServiceAvailability([
    {
      id: service.id,
      enabled: true,
      price: service.id === VALIDATION.id ? 1000 : 3000,
      bulk: {
        enabled: true,
        maxIdsPerSubmission: 100,
        slipFee: 0,
      },
      ...overrides,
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
    completed: 0,
    failed: 0,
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
  slipAvailable: true,
  hasSlip: true,
  slipFee: 0,
  slipFeeCharged: false,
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
  vi.restoreAllMocks();
});

describe("Task B bulk services", () => {
  it.each([
    ["nimc-nin-validation", "NIN Validation"],
    ["nimc-ipe-clearance", "IPE Clearance"],
  ])(
    "keeps %s locked with no wallet or job requests unless the server enables it",
    (serviceId, name) => {
      const service = getServiceById(serviceId);
      setServiceAvailability([
        {
          id: "nimc-nin-personalization",
          enabled: true,
          price: 5000,
          bulk: { enabled: true, slipFee: 0 },
        },
      ]);
      const get = vi.fn();
      const post = vi.fn();
      renderPage({ service, get, post });

      expect(screen.getByRole("heading", { name })).toBeTruthy();
      expect(screen.getByText("Requires NIMC licence")).toBeTruthy();
      expect(
        screen.getByText(/No request was sent and no wallet debit/i),
      ).toBeTruthy();
      expect(get).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
    },
  );

  it("NIN Validation: validates 11-digit NINs, submits with an idempotency key, renders DOB, and exports success/failed/all CSV", async () => {
    enableService(VALIDATION);
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 5000 };
      if (endpoint.startsWith("/bulk-jobs?")) {
        return listResponse({
          jobs: [validationJob()],
          stats: { total: 1, completed: 1 },
        });
      }
      return {};
    });
    const post = vi.fn(async (endpoint) => {
      if (endpoint === "/bulk-jobs") {
        return {
          success: true,
          count: 2,
          total: 2000,
          balance: 3000,
          jobs: [],
        };
      }
      return {};
    });

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const createObjectURL = vi.fn(() => "blob:validation");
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
      expect(screen.getByText("Unique NINs")).toBeTruthy();
      expect(screen.getByText("Price per NIN")).toBeTruthy();

      // Table columns follow the Task B contract and show masked values only.
      for (const heading of [
        "NIN masked",
        "Status",
        "DOB",
        "Message",
        "Date",
        "Actions",
      ]) {
        expect(screen.getByRole("columnheader", { name: heading })).toBeTruthy();
      }
      expect(await screen.findByText("12*******01")).toBeTruthy();
      expect(screen.getByText("19******14")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Copy successful" })).toBeNull();

      const textarea = screen.getByLabelText("NINs");
      fireEvent.change(textarea, { target: { value: "12345, abcdefghijk" } });
      fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
      expect((await screen.findByRole("alert")).textContent).toContain(
        "Invalid NIN format",
      );

      fireEvent.change(textarea, {
        target: { value: "12345678901, 12345678901\n10987654321" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Submit 2 NINs?")).toBeTruthy();
      expect(within(dialog).getByText("Unique NINs")).toBeTruthy();
      expect(within(dialog).getByText("Price per NIN")).toBeTruthy();
      expect(within(dialog).getByText("2")).toBeTruthy();
      fireEvent.click(within(dialog).getByRole("button", { name: "Pay & submit" }));

      await waitFor(() => {
        expect(post).toHaveBeenCalledTimes(1);
      });
      const [endpoint, body, options] = post.mock.calls[0];
      expect(endpoint).toBe("/bulk-jobs");
      expect(body).toEqual({
        serviceId: VALIDATION.id,
        trackingIds: ["12345678901", "10987654321"],
      });
      expect(options.idempotencyKey).toBeTruthy();
      expect(
        await screen.findByText(/Submitted 2 NINs for/),
      ).toBeTruthy();

      const exportMode = screen.getByLabelText("CSV export filter");
      expect(
        Array.from(exportMode.querySelectorAll("option")).map(
          (option) => option.value,
        ),
      ).toEqual(["all", "success", "failed"]);

      fireEvent.change(exportMode, { target: { value: "success" } });
      fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
      await waitFor(() => {
        expect(
          get.mock.calls.some(
            ([url]) =>
              url.startsWith("/bulk-jobs?") &&
              url.includes(`serviceId=${VALIDATION.id}`) &&
              url.includes("status=completed") &&
              url.includes("limit=100"),
          ),
        ).toBe(true);
      });
      expect(await screen.findByText(/Exported 1 masked job/)).toBeTruthy();
      expect(createObjectURL).toHaveBeenCalled();
      expect(clickSpy).toHaveBeenCalled();

      createObjectURL.mockClear();
      fireEvent.change(exportMode, { target: { value: "failed" } });
      fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
      await waitFor(() => {
        expect(
          get.mock.calls.some(
            ([url]) =>
              url.startsWith("/bulk-jobs?") && url.includes("status=failed"),
          ),
        ).toBe(true);
      });
      // The test mock returns one completed job; a failed-only export filters it out.
      expect(await screen.findByText("No jobs to export.")).toBeTruthy();
      expect(createObjectURL).not.toHaveBeenCalled();
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });

  it("IPE Clearance: validates 15-character inputs, renders its columns, and copies successful results through the audited endpoint", async () => {
    enableService(IPE);
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 9000 };
      if (endpoint.startsWith("/bulk-jobs?")) {
        return listResponse({
          jobs: [ipeJob()],
          stats: { total: 1, completed: 1 },
        });
      }
      return {};
    });
    const copiedText = "IPE1234567890AB\tOLD-TRK-123456\t34567890123";
    const post = vi.fn(async (endpoint) => {
      if (endpoint === "/bulk-jobs/copy-successful") {
        return { success: true, count: 1, text: copiedText };
      }
      if (endpoint === "/bulk-jobs") {
        return {
          success: true,
          count: 2,
          total: 6000,
          balance: 3000,
          jobs: [],
        };
      }
      return {};
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    try {
      renderPage({ service: IPE, get, post });
      expect(
        await screen.findByRole("heading", { name: "IPE Clearance" }),
      ).toBeTruthy();
      expect(screen.getByText("Unique inputs")).toBeTruthy();
      expect(screen.getByText("Price per input")).toBeTruthy();

      for (const heading of [
        "Input masked",
        "Status",
        "Old tracking ID",
        "NIN masked",
        "Message",
        "Date",
      ]) {
        expect(screen.getByRole("columnheader", { name: heading })).toBeTruthy();
      }
      expect(await screen.findByText("IP************AB")).toBeTruthy();
      expect(screen.getByText("OL*********56")).toBeTruthy();
      expect(screen.queryByLabelText("CSV export filter")).toBeNull();

      const textarea = screen.getByLabelText("Inputs");
      fireEvent.change(textarea, {
        target: { value: "SHORT, IPE1234567890AB1" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
      expect((await screen.findByRole("alert")).textContent).toContain(
        "Invalid input format",
      );

      fireEvent.change(textarea, {
        target: { value: "IPE1234567890AB\nIPE0987654321XY" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Submit 2 inputs?")).toBeTruthy();
      expect(within(dialog).getByText("Unique inputs")).toBeTruthy();
      expect(within(dialog).getByText("Price per input")).toBeTruthy();
      expect(within(dialog).getByText("2")).toBeTruthy();
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

      fireEvent.click(screen.getByRole("button", { name: "Copy successful" }));
      await waitFor(() => {
        expect(post).toHaveBeenCalledWith(
          "/bulk-jobs/copy-successful",
          { serviceId: IPE.id },
          { auth: true },
        );
      });
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledWith(copiedText);
      });
      expect(
        await screen.findByText("Copied 1 successful result."),
      ).toBeTruthy();
    } finally {
      delete navigator.clipboard;
    }
  });
});

describe("Task B bulk helpers", () => {
  it("parses NIN Validation and IPE Clearance formats with their single configured pattern", () => {
    const nins = parseTrackingIds(
      "12345678901, 12345678901\n1234567890\t1234567890A",
      VALIDATION.bulk.trackingIdPattern,
    );
    expect(nins.uniqueIds).toEqual([
      "12345678901",
      "1234567890",
      "1234567890A",
    ]);
    expect(nins.duplicatesRemoved).toBe(1);
    expect(nins.invalidIds).toEqual(["1234567890", "1234567890A"]);

    const inputs = parseTrackingIds(
      "IPE1234567890AB IPE1234567890AB\nIPE1234567890AB1 ipe1234567890ab",
      IPE.bulk.trackingIdPattern,
    );
    expect(inputs.uniqueIds).toEqual([
      "IPE1234567890AB",
      "IPE1234567890AB1",
      "ipe1234567890ab",
    ]);
    expect(inputs.invalidIds).toEqual(["IPE1234567890AB1"]);
  });

  it("builds NIN Validation CSV rows with NIN masked, status, DOB, message and date only", () => {
    const csv = buildBulkJobsCsv(
      [
        validationJob({
          status: "completed",
          result: { dateOfBirth: "19******14", message: "Record validated." },
        }),
        validationJob({
          id: "val-job-2",
          status: "rejected",
          inputMasked: "98*******09",
          maskedInputs: { nin: "98*******09" },
          result: null,
          rejectionReason: "NIN record not found at NIMC.",
        }),
      ],
      "NIN Validation",
      { serviceId: VALIDATION.id, mode: "all" },
    );
    expect(csv).toContain("NIN masked");
    expect(csv).toContain("DOB");
    expect(csv).toContain("12*******01");
    expect(csv).toContain("19******14");
    expect(csv).toContain("Record validated.");
    expect(csv).toContain("Rejected");
    expect(csv).toContain("NIN record not found at NIMC.");
    expect(csv).not.toContain("12345678901");
    expect(csv).not.toContain("1990-05-14");
  });

  it("builds IPE Clearance CSV rows with input masked, old tracking ID, NIN masked, message and date only", () => {
    const csv = buildBulkJobsCsv(
      [
        ipeJob({
          result: {
            oldTrackingId: "OL*********56",
            nin: "34*******23",
            message: "Clearance issued.",
          },
        }),
      ],
      "IPE Clearance",
      { serviceId: IPE.id, mode: "all" },
    );
    expect(csv).toContain("Input masked");
    expect(csv).toContain("Old tracking ID");
    expect(csv).toContain("NIN masked");
    expect(csv).toContain("IP************AB");
    expect(csv).toContain("OL*********56");
    expect(csv).toContain("34*******23");
    expect(csv).toContain("Clearance issued.");
    expect(csv).not.toContain("IPE1234567890AB");
    expect(csv).not.toContain("OLD-TRK-123456");
    expect(csv).not.toContain("34567890123");
  });
});
