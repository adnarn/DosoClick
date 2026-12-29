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
import { formatNaira } from "@/utils/formatNaira";
import BulkJobPage, {
  buildBulkJobsCsv,
  parseTrackingIds,
} from "./BulkJobPage";

const VALIDATION = getServiceById("nimc-nin-validation");
const MOD = getServiceById("nimc-mod-validation");
const IPE = getServiceById("nimc-ipe-clearance");

const enableService = (service, overrides = {}) =>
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
    successful: 0,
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
    ["nimc-mod-validation", "Mod Validation"],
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

  it("NIN Validation: validates 11-digit NINs, shows summary cards and valid/invalid counts, and exports success/failed/all CSV", async () => {
    enableService(VALIDATION);
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 5000 };
      if (endpoint.startsWith("/bulk-jobs?")) {
        return listResponse({
          jobs: [validationJob()],
          stats: {
            total: 2,
            completed: 1,
            successful: 1,
            failed: 1,
            successRate: 50,
            lastValidationAt: "2026-12-02T10:00:00.000Z",
          },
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

      const cards = screen.getByRole("region", {
        name: "Bulk job summary",
      });
      expect(within(cards).getByText("Total")).toBeTruthy();
      expect(within(cards).getByText("Successful")).toBeTruthy();
      expect(within(cards).getByText("Failed")).toBeTruthy();
      expect(within(cards).getByText("Success rate")).toBeTruthy();
      expect(within(cards).getByText("Last validation")).toBeTruthy();
      expect(within(cards).getByText("50%")).toBeTruthy();

      // Table columns follow the Task B contract and show masked values only.
      for (const heading of [
        "S/N",
        "NIN masked",
        "Status",
        "DOB",
        "Message",
        "Date / time",
        "Actions",
      ]) {
        expect(screen.getByRole("columnheader", { name: heading })).toBeTruthy();
      }
      expect(await screen.findByText("12*******01")).toBeTruthy();
      expect(screen.getByText("19******14")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Copy successful" })).toBeNull();

      const pageSize = screen.getByLabelText("Page size");
      expect(pageSize.value).toBe("10");
      fireEvent.change(pageSize, { target: { value: "25" } });
      await waitFor(() => {
        expect(
          get.mock.calls.some(
            ([url]) =>
              url.startsWith("/bulk-jobs?") &&
              url.includes(`serviceId=${VALIDATION.id}`) &&
              url.includes("limit=25"),
          ),
        ).toBe(true);
      });

      const summary = screen.getByLabelText("Submission summary");
      expect(within(summary).getByText("Total")).toBeTruthy();
      expect(within(summary).getByText("Valid")).toBeTruthy();
      expect(within(summary).getByText("Invalid")).toBeTruthy();
      expect(within(summary).getByText("Price per NIN")).toBeTruthy();
      expect(within(summary).getByText("Total price")).toBeTruthy();

      const textarea = screen.getByLabelText("NINs");
      fireEvent.change(textarea, {
        target: { value: "12345678901, 12345, abcdefghijk" },
      });
      expect(within(summary).getByText("3")).toBeTruthy();
      expect(within(summary).getByText("1")).toBeTruthy();
      expect(within(summary).getByText("2")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
      expect((await screen.findByRole("alert")).textContent).toContain(
        "Invalid NIN format",
      );
      expect(screen.queryByRole("dialog")).toBeNull();

      fireEvent.change(textarea, {
        target: { value: "12345678901, 12345678901\n10987654321" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Submit 2 NINs?")).toBeTruthy();
      expect(within(dialog).getByText("Total")).toBeTruthy();
      expect(within(dialog).getByText("Valid")).toBeTruthy();
      expect(within(dialog).getByText("Invalid")).toBeTruthy();
      expect(within(dialog).getByText("Total price")).toBeTruthy();
      expect(within(dialog).getByText(formatNaira(2000))).toBeTruthy();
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

      fireEvent.change(exportMode, { target: { value: "all" } });
      fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
      await waitFor(() => {
        expect(
          get.mock.calls.some(
            ([url]) =>
              url.startsWith("/bulk-jobs?") &&
              url.includes(`serviceId=${VALIDATION.id}`) &&
              url.includes("limit=100") &&
              !url.includes("status="),
          ),
        ).toBe(true);
      });
      expect(await screen.findByText(/Exported 1 masked job/)).toBeTruthy();

      createObjectURL.mockClear();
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

  it("Mod Validation: submits 11-digit NINs at its own price, renders S/N and DOB columns, and exports masked CSV", async () => {
    enableService(MOD);
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 5000 };
      if (endpoint.startsWith("/bulk-jobs?")) {
        return listResponse({
          jobs: [
            validationJob({
              id: "mod-job-1",
              serviceId: MOD.id,
              serviceName: MOD.name,
              reference: "SRV-MOD-1",
              amount: 1500,
              inputMasked: "45*******34",
              maskedInput: "45*******34",
              ninMasked: "45*******34",
              maskedInputs: { nin: "45*******34" },
              result: {
                dateOfBirth: "19******02",
                message: "Modification record validated.",
              },
            }),
          ],
          stats: {
            total: 1,
            completed: 1,
            successful: 1,
            failed: 0,
            successRate: 100,
            lastValidationAt: "2026-12-02T10:00:00.000Z",
          },
        });
      }
      return {};
    });
    const post = vi.fn(async (endpoint) => {
      if (endpoint === "/bulk-jobs") {
        return {
          success: true,
          count: 2,
          total: 3000,
          balance: 2000,
          jobs: [],
        };
      }
      return {};
    });

    renderPage({ service: MOD, get, post });
    expect(
      await screen.findByRole("heading", { name: "Mod Validation" }),
    ).toBeTruthy();
    expect(await screen.findByText("45*******34")).toBeTruthy();
    expect(screen.getByText("19******02")).toBeTruthy();
    expect(screen.getByText("Modification record validated.")).toBeTruthy();
    for (const heading of [
      "S/N",
      "NIN masked",
      "Status",
      "DOB",
      "Message",
      "Date / time",
      "Actions",
    ]) {
      expect(screen.getByRole("columnheader", { name: heading })).toBeTruthy();
    }

    const textarea = screen.getByLabelText("NINs");
    fireEvent.change(textarea, {
      target: { value: "45678901234, 56789012345, 45678901234" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Submit 2 NINs?")).toBeTruthy();
    expect(within(dialog).getByText(formatNaira(3000))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Pay & submit" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledTimes(1);
    });
    const [endpoint, body, options] = post.mock.calls[0];
    expect(endpoint).toBe("/bulk-jobs");
    expect(body).toEqual({
      serviceId: MOD.id,
      trackingIds: ["45678901234", "56789012345"],
    });
    expect(options.idempotencyKey).toBeTruthy();
    expect(await screen.findByText(/Submitted 2 NINs/)).toBeTruthy();
  });

  it("IPE Clearance: validates 15-character inputs, renders Task C cards and columns, exports success/failed/all CSV, and copies masked successful results", async () => {
    enableService(IPE);
    const failedJob = ipeJob({
      id: "ipe-job-2",
      reference: "SRV-IPE-2",
      status: "rejected",
      inputMasked: "IP************XY",
      maskedInput: "IP************XY",
      maskedInputs: { input: "IP************XY" },
      result: null,
      rejectionReason: "IPE record not found at NIMC.",
      completedAt: null,
    });
    const jobs = [ipeJob(), failedJob];
    const get = vi.fn(async (endpoint) => {
      if (endpoint === "/wallet") return { balance: 9000 };
      if (endpoint.startsWith("/bulk-jobs?")) {
        return listResponse({
          jobs,
          stats: {
            total: 2,
            completed: 1,
            successful: 1,
            failed: 1,
            successRate: 50,
            lastValidationAt: "2026-12-02T10:00:00.000Z",
          },
        });
      }
      return {};
    });
    const maskedCopyText = [
      "IP************AB",
      "OL*********56",
      "34*******23",
    ].join("\t");
    const post = vi.fn(async (endpoint) => {
      if (endpoint === "/bulk-jobs/copy-successful") {
        return { success: true, count: 1, text: maskedCopyText };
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
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const createObjectURL = vi.fn(() => "blob:ipe");
    const revokeObjectURL = vi.fn();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;

    try {
      renderPage({ service: IPE, get, post });
      expect(
        await screen.findByRole("heading", { name: "IPE Clearance" }),
      ).toBeTruthy();
      expect(screen.getByText("Unique inputs")).toBeTruthy();
      expect(screen.getByText("Price per input")).toBeTruthy();

      const cards = screen.getByRole("region", {
        name: "Bulk job summary",
      });
      expect(within(cards).getByText("Total")).toBeTruthy();
      expect(within(cards).getByText("Successful")).toBeTruthy();
      expect(within(cards).getByText("Failed")).toBeTruthy();
      expect(within(cards).getByText("2")).toBeTruthy();
      expect(within(cards).getAllByText("1")).toHaveLength(2);
      expect(within(cards).queryByText("Success rate")).toBeNull();
      expect(within(cards).queryByText("Last validation")).toBeNull();

      for (const heading of [
        "S/N",
        "Input masked",
        "Status",
        "Old tracking ID",
        "NIN masked",
        "Message",
        "Date / time",
        "Actions",
      ]) {
        expect(screen.getByRole("columnheader", { name: heading })).toBeTruthy();
      }
      expect(screen.queryByRole("columnheader", { name: "Date" })).toBeNull();
      expect(await screen.findByText("IP************AB")).toBeTruthy();
      expect(screen.getByText("IP************XY")).toBeTruthy();
      expect(screen.getByText("OL*********56")).toBeTruthy();
      expect(screen.getByText("34*******23")).toBeTruthy();
      expect(screen.getByText("Clearance issued.")).toBeTruthy();
      expect(screen.getByText("IPE record not found at NIMC.")).toBeTruthy();
      expect(screen.getByText("No file")).toBeTruthy();

      const exportMode = screen.getByLabelText("CSV export filter");
      expect(
        Array.from(exportMode.querySelectorAll("option")).map(
          (option) => option.value,
        ),
      ).toEqual(["all", "success", "failed"]);

      createObjectURL.mockClear();
      fireEvent.change(exportMode, { target: { value: "all" } });
      fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
      await waitFor(() => {
        expect(
          get.mock.calls.some(
            ([url]) =>
              url.startsWith("/bulk-jobs?") &&
              url.includes(`serviceId=${IPE.id}`) &&
              url.includes("limit=100") &&
              !url.includes("status="),
          ),
        ).toBe(true);
      });
      expect(
        await screen.findByText("Exported 2 masked jobs to CSV."),
      ).toBeTruthy();
      expect(createObjectURL).toHaveBeenCalled();
      expect(clickSpy).toHaveBeenCalled();

      createObjectURL.mockClear();
      fireEvent.change(exportMode, { target: { value: "success" } });
      fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
      await waitFor(() => {
        expect(
          get.mock.calls.some(
            ([url]) =>
              url.startsWith("/bulk-jobs?") &&
              url.includes(`serviceId=${IPE.id}`) &&
              url.includes("status=completed") &&
              url.includes("limit=100"),
          ),
        ).toBe(true);
      });
      expect(
        await screen.findByText("Exported 1 masked job to CSV."),
      ).toBeTruthy();
      expect(createObjectURL).toHaveBeenCalled();

      createObjectURL.mockClear();
      fireEvent.change(exportMode, { target: { value: "failed" } });
      fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
      await waitFor(() => {
        expect(
          get.mock.calls.some(
            ([url]) =>
              url.startsWith("/bulk-jobs?") &&
              url.includes(`serviceId=${IPE.id}`) &&
              url.includes("status=failed"),
          ),
        ).toBe(true);
      });
      expect(
        await screen.findByText("Exported 1 masked job to CSV."),
      ).toBeTruthy();
      expect(createObjectURL).toHaveBeenCalled();

      const textarea = screen.getByLabelText("Inputs");
      fireEvent.change(textarea, {
        target: { value: "SHORT, IPE1234567890AB1, IPE1234567890!B" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
      expect((await screen.findByRole("alert")).textContent).toContain(
        "Invalid input format",
      );
      expect(screen.queryByRole("dialog")).toBeNull();

      fireEvent.change(textarea, {
        target: { value: "IPE1234567890AB\nIPE0987654321XY" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Continue to confirm" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Submit 2 inputs?")).toBeTruthy();
      expect(within(dialog).getByText("Unique inputs")).toBeTruthy();
      expect(within(dialog).getByText("Price per input")).toBeTruthy();
      expect(within(dialog).getByText("2")).toBeTruthy();
      expect(within(dialog).getByText(formatNaira(6000))).toBeTruthy();
      fireEvent.click(within(dialog).getByRole("button", { name: "Pay & submit" }));

      await waitFor(() => {
        expect(post).toHaveBeenCalledWith(
          "/bulk-jobs",
          {
            serviceId: IPE.id,
            trackingIds: ["IPE1234567890AB", "IPE0987654321XY"],
          },
          expect.objectContaining({ idempotencyKey: expect.any(String) }),
        );
      });
      expect(await screen.findByText(/Submitted 2 inputs for/)).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Copy successful" }));
      await waitFor(() => {
        expect(post).toHaveBeenCalledWith(
          "/bulk-jobs/copy-successful",
          { serviceId: IPE.id },
          { auth: true },
        );
      });
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledWith(maskedCopyText);
      });
      expect(
        await screen.findByText("Copied 1 successful result."),
      ).toBeTruthy();
      expect(maskedCopyText).not.toContain("IPE1234567890AB");
      expect(maskedCopyText).not.toContain("OLD-TRK-123456");
      expect(maskedCopyText).not.toContain("34567890123");
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
      delete navigator.clipboard;
    }
  });
});

describe("Task B bulk helpers", () => {
  it("parses NIN Validation, Mod Validation, and IPE Clearance formats with their single configured pattern", () => {
    const nins = parseTrackingIds(
      "12345678901, 12345678901\n1234567890\t1234567890A",
      VALIDATION.bulk.trackingIdPattern,
    );
    expect(nins.uniqueIds).toEqual([
      "12345678901",
      "1234567890",
      "1234567890A",
    ]);
    expect(nins.validIds).toEqual(["12345678901"]);
    expect(nins.validCount).toBe(1);
    expect(nins.invalidCount).toBe(2);
    expect(nins.duplicatesRemoved).toBe(1);
    expect(nins.invalidIds).toEqual(["1234567890", "1234567890A"]);

    const modNins = parseTrackingIds(
      "45678901234, 4567890123, 45678901234",
      MOD.bulk.trackingIdPattern,
    );
    expect(modNins.uniqueIds).toEqual(["45678901234", "4567890123"]);
    expect(modNins.validIds).toEqual(["45678901234"]);
    expect(modNins.invalidIds).toEqual(["4567890123"]);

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

  it("builds NIN Validation and Mod Validation CSV rows with S/N, NIN masked, status, DOB, message and date/time only", () => {
    for (const [service, serviceName] of [
      [VALIDATION, "NIN Validation"],
      [MOD, "Mod Validation"],
    ]) {
      const csv = buildBulkJobsCsv(
        [
          validationJob({
            serviceId: service.id,
            serviceName,
            status: "completed",
            result: { dateOfBirth: "19******14", message: "Record validated." },
          }),
          validationJob({
            id: "val-job-2",
            serviceId: service.id,
            serviceName,
            status: "rejected",
            inputMasked: "98*******09",
            maskedInputs: { nin: "98*******09" },
            result: null,
            rejectionReason: "NIN record not found at NIMC.",
          }),
        ],
        serviceName,
        { serviceId: service.id, mode: "all" },
      );
      expect(csv).toContain("S/N");
      expect(csv).toContain("NIN masked");
      expect(csv).toContain("DOB");
      expect(csv).toContain("Date / time");
      expect(csv).toContain("12*******01");
      expect(csv).toContain("19******14");
      expect(csv).toContain("Record validated.");
      expect(csv).toContain("Rejected");
      expect(csv).toContain("NIN record not found at NIMC.");
      expect(csv).not.toContain("12345678901");
      expect(csv).not.toContain("1990-05-14");
    }
  });

  it("builds IPE Clearance CSV rows with S/N, masked input, old tracking ID, masked NIN, message, and date / time only", () => {
    const csv = buildBulkJobsCsv(
      [
        ipeJob({
          result: {
            oldTrackingId: "OL*********56",
            nin: "34*******23",
            message: "Clearance issued.",
          },
        }),
        ipeJob({
          id: "ipe-job-2",
          status: "rejected",
          inputMasked: "IP************XY",
          maskedInput: "IP************XY",
          maskedInputs: { input: "IP************XY" },
          result: null,
          rejectionReason: "IPE record not found at NIMC.",
          completedAt: null,
          createdAt: "2026-12-01T11:00:00.000Z",
        }),
      ],
      "IPE Clearance",
      { serviceId: IPE.id, mode: "all" },
    );
    const lines = csv.split("\n");
    expect(lines[0]).toBe(
      [
        "S/N",
        "Input masked",
        "Status",
        "Old tracking ID",
        "NIN masked",
        "Message",
        "Date / time",
        "service",
      ]
        .map((cell) => `"${cell}"`)
        .join(","),
    );
    expect(lines[0]).not.toContain("Actions");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('"1","IP************AB","Completed"');
    expect(lines[1]).toContain("OL*********56");
    expect(lines[1]).toContain("34*******23");
    expect(lines[1]).toContain("Clearance issued.");
    expect(lines[2]).toContain('"2","IP************XY","Rejected"');
    expect(lines[2]).toContain("IPE record not found at NIMC.");
    expect(csv).not.toContain("IPE1234567890AB");
    expect(csv).not.toContain("IPE0987654321XY");
    expect(csv).not.toContain("OLD-TRK-123456");
    expect(csv).not.toContain("34567890123");
  });
});
