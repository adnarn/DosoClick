import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import ApiContext from "@/contexts/ApiContext";
import AdminPinStockPage from "./pinStock";

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const makeItem = (overrides = {}) => ({
  id: "stock-1",
  serviceId: "waec-checker-pin",
  serviceName: "Checker PIN",
  status: "available",
  batch: "batch-a",
  costPrice: 3500,
  hasSerial: true,
  pinMasked: "WA***01",
  serialMasked: "WS***01",
  requestId: null,
  soldAt: null,
  disabledAt: null,
  replacedAt: null,
  replacedByItemId: null,
  replacementForItemId: null,
  refundedAt: null,
  refundReference: null,
  faultyReason: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  ...overrides,
});

const makeCounts = ({
  available = 5,
  sold = 1,
  disabled = 2,
  lowStockThreshold = 2,
  lowStock = available <= lowStockThreshold,
} = {}) => ({
  "waec-checker-pin": {
    available,
    sold,
    disabled,
    total: available + sold + disabled,
    lowStockThreshold,
    lowStock,
  },
  "waec-verification-pin": {
    available: 4,
    sold: 0,
    disabled: 0,
    total: 4,
    lowStockThreshold,
    lowStock: false,
  },
  "neco-token": {
    available: 6,
    sold: 0,
    disabled: 0,
    total: 6,
    lowStockThreshold,
    lowStock: false,
  },
  "neco-everify-pin": {
    available: 6,
    sold: 0,
    disabled: 0,
    total: 6,
    lowStockThreshold,
    lowStock: false,
  },
});

const readBlobText = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("read failed"));
    reader.readAsText(blob);
  });

const setupApi = ({
  items = [
    makeItem(),
    makeItem({
      id: "stock-sold",
      status: "sold",
      batch: "batch-b",
      pinMasked: "SO***01",
      serialMasked: "SS***01",
      requestId: "request-1",
      soldAt: "2026-12-02T10:00:00.000Z",
    }),
  ],
  counts = makeCounts(),
  lowStockThreshold = 2,
  pagination = { page: 1, limit: 10, total: 2, totalPages: 1 },
  postImpl,
} = {}) => {
  const get = vi.fn(async (endpoint) => {
    if (endpoint.startsWith("/admin/pin-stock?")) {
      return {
        success: true,
        items,
        counts,
        lowStockThreshold,
        pagination,
      };
    }
    throw new Error(`Unexpected GET ${endpoint}`);
  });
  const post = vi.fn(
    postImpl ||
      (async (endpoint) => {
        if (endpoint === "/admin/pin-stock") {
          return { success: true, item: makeItem() };
        }
        if (endpoint.endsWith("/disable")) {
          return { success: true, item: makeItem({ status: "disabled" }) };
        }
        if (endpoint.endsWith("/replace")) {
          return {
            success: true,
            replacement: makeItem({ id: "stock-replacement" }),
            requestId: "request-1",
          };
        }
        if (endpoint.endsWith("/refund")) {
          return {
            success: true,
            requestId: "request-1",
            refundReference: "REFUND-ABC123",
            balanceAfter: 52000,
          };
        }
        return { success: true };
      }),
  );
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
      <AdminPinStockPage />
    </ApiContext.Provider>,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("AdminPinStockPage", () => {
  it("renders the service selector, counts and masked inventory, and filters stock requests", async () => {
    const { get, api } = setupApi({
      pagination: { page: 1, limit: 10, total: 12, totalPages: 2 },
    });
    renderPage(api);

    expect(await screen.findByText("WA***01")).toBeTruthy();
    expect(screen.getByText("SO***01")).toBeTruthy();
    expect(screen.getByText("WA***01").closest("tr").textContent).not.toContain(
      "WAEC-RAW-PIN",
    );

    const counts = screen.getByLabelText("PIN stock counts");
    expect(within(counts).getByText("Available").parentElement.textContent).toContain(
      "5",
    );
    expect(within(counts).getByText("Sold").parentElement.textContent).toContain(
      "1",
    );
    expect(within(counts).getByText("Disabled").parentElement.textContent).toContain(
      "2",
    );

    const select = screen.getByLabelText("Service");
    expect(
      Array.from(select.querySelectorAll("option")).map((option) => option.value),
    ).toEqual([
      "waec-checker-pin",
      "waec-verification-pin",
      "neco-token",
      "neco-everify-pin",
    ]);
    expect(select.value).toBe("waec-checker-pin");

    expect(
      get.mock.calls.some(
        ([url]) =>
          url.startsWith("/admin/pin-stock?") &&
          url.includes("serviceId=waec-checker-pin") &&
          url.includes("page=1") &&
          url.includes("limit=10"),
      ),
    ).toBe(true);
    expect(get.mock.calls[0][1]).toEqual({ auth: true });

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => {
      expect(
        get.mock.calls.some(
          ([url]) =>
            url.startsWith("/admin/pin-stock?") && url.includes("page=2"),
        ),
      ).toBe(true);
    });

    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "sold" },
    });
    await waitFor(() => {
      expect(
        get.mock.calls.some(
          ([url]) =>
            url.startsWith("/admin/pin-stock?") &&
            url.includes("status=sold") &&
            url.includes("page=1"),
        ),
      ).toBe(true);
    });

    fireEvent.change(screen.getByLabelText("Filter by batch"), {
      target: { value: "batch-b" },
    });
    await waitFor(() => {
      expect(
        get.mock.calls.some(
          ([url]) =>
            url.startsWith("/admin/pin-stock?") &&
            url.includes("batch=batch-b") &&
            url.includes("status=sold"),
        ),
      ).toBe(true);
    });

    fireEvent.change(select, { target: { value: "neco-token" } });
    await waitFor(() => {
      expect(
        get.mock.calls.some(
          ([url]) =>
            url.startsWith("/admin/pin-stock?") &&
            url.includes("serviceId=neco-token") &&
            !url.includes("status=") &&
            !url.includes("batch=") &&
            url.includes("page=1"),
        ),
      ).toBe(true);
    });
  });

  it("adds a single PIN, requires a serial for WAEC, sends the expected body and clears typed secrets", async () => {
    const { post, api } = setupApi();
    renderPage(api);
    await screen.findByText("WA***01");

    const addForm = screen.getByRole("form", { name: "Add single PIN form" });
    fireEvent.change(within(addForm).getByLabelText("PIN"), {
      target: { value: "  WAEC-RAW-PIN-9001  " },
    });
    fireEvent.click(within(addForm).getByRole("button", { name: "Add PIN" }));
    expect(
      await screen.findByText("Serial number is required for WAEC PINs."),
    ).toBeTruthy();
    expect(post).not.toHaveBeenCalled();

    fireEvent.change(within(addForm).getByLabelText("Serial number"), {
      target: { value: "  WAEC-RAW-SERIAL-9001  " },
    });
    fireEvent.change(within(addForm).getByLabelText("Batch"), {
      target: { value: "Batch-Z" },
    });
    fireEvent.change(within(addForm).getByLabelText("Cost price (NGN)"), {
      target: { value: "3500" },
    });
    fireEvent.click(within(addForm).getByRole("button", { name: "Add PIN" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/pin-stock",
        {
          serviceId: "waec-checker-pin",
          pin: "WAEC-RAW-PIN-9001",
          serial: "WAEC-RAW-SERIAL-9001",
          batch: "Batch-Z",
          costPrice: 3500,
        },
        { auth: true },
      );
    });
    expect(within(addForm).getByLabelText("PIN").value).toBe("");
    expect(within(addForm).getByLabelText("Serial number").value).toBe("");
    expect(document.body.textContent).not.toContain("WAEC-RAW-PIN-9001");
    expect(document.body.textContent).not.toContain("WAEC-RAW-SERIAL-9001");

    fireEvent.change(screen.getByLabelText("Service"), {
      target: { value: "neco-token" },
    });
    expect(
      screen.getByText("NECO PINs do not require a serial number (optional)."),
    ).toBeTruthy();
    fireEvent.change(within(addForm).getByLabelText("PIN"), {
      target: { value: "NECO-RAW-PIN-9002" },
    });
    fireEvent.click(within(addForm).getByRole("button", { name: "Add PIN" }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/pin-stock",
        { serviceId: "neco-token", pin: "NECO-RAW-PIN-9002" },
        { auth: true },
      );
    });
  });

  it("previews CSV rows as valid/invalid/duplicate before import and clears the chosen file afterward", async () => {
    const csv = [
      "serviceId,pin,serial,batch,costPrice",
      "waec-checker-pin,WAEC-CSV-SECRET-1,WAEC-CSV-SERIAL-1,batch-csv,3500",
      "waec-checker-pin,,MISSING-SECRET,batch-csv,3500",
      "waec-checker-pin,WAEC-CSV-SECRET-1,WAEC-CSV-SERIAL-1,batch-csv,3500",
    ].join("\n");
    const previewResponse = {
      success: true,
      valid: [
        {
          row: 2,
          serviceId: "waec-checker-pin",
          pinMasked: "WA***-1",
          serialMasked: "WA***-1",
          batch: "batch-csv",
          costPrice: 3500,
        },
      ],
      invalid: [
        {
          row: 3,
          serviceId: "waec-checker-pin",
          pinMasked: null,
          serialMasked: "MI***ET",
          reason: "PIN is required.",
        },
      ],
      duplicate: [
        {
          row: 4,
          serviceId: "waec-checker-pin",
          pinMasked: "WA***-1",
          serialMasked: "WA***-1",
          reason: "Duplicate row in CSV.",
        },
      ],
      summary: {
        total: 3,
        valid: 1,
        invalid: 1,
        duplicate: 1,
        byService: {},
      },
    };
    const { post, api } = setupApi({
      postImpl: async (endpoint) => {
        if (endpoint === "/admin/pin-stock/csv/preview") return previewResponse;
        if (endpoint === "/admin/pin-stock/csv/import") {
          return { success: true, insertedCount: 1, ...previewResponse };
        }
        return { success: true };
      },
    });
    renderPage(api);
    await screen.findByText("WA***01");

    const fileInput = screen.getByLabelText("CSV file");
    expect(
      screen.getByText("serviceId,pin,serial,batch,costPrice"),
    ).toBeTruthy();
    fireEvent.change(fileInput, {
      target: {
        files: [new File([csv], "pins.csv", { type: "text/csv" })],
      },
    });

    await screen.findByText(/Selected file:/);
    expect(
      screen.getByRole("button", { name: "Preview CSV" }),
    ).toBeTruthy();
    expect(post).not.toHaveBeenCalledWith(
      "/admin/pin-stock/csv/preview",
      expect.anything(),
      expect.anything(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Preview CSV" }));

    const summary = await screen.findByLabelText("CSV preview summary");
    expect(
      within(summary).getByText("Valid").parentElement.textContent,
    ).toContain("1");
    expect(
      within(summary).getByText("Invalid").parentElement.textContent,
    ).toContain("1");
    expect(
      within(summary).getByText("Duplicate").parentElement.textContent,
    ).toContain("1");

    expect(await screen.findByText("PIN is required.")).toBeTruthy();
    expect(screen.getByText("Duplicate row in CSV.")).toBeTruthy();
    expect(screen.getAllByText("WA***-1").length).toBeGreaterThan(0);
    expect(screen.getByText(/Selected file:/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("WAEC-CSV-SECRET-1");
    expect(document.body.textContent).not.toContain("WAEC-CSV-SERIAL-1");

    expect(post).toHaveBeenCalledWith(
      "/admin/pin-stock/csv/preview",
      { csv, serviceId: "waec-checker-pin" },
      { auth: true },
    );
    expect(post).not.toHaveBeenCalledWith(
      "/admin/pin-stock/csv/import",
      expect.anything(),
      expect.anything(),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Import 1 valid PIN" }),
    );
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/pin-stock/csv/import",
        { csv, serviceId: "waec-checker-pin" },
        { auth: true },
      );
    });
    await waitFor(() => {
      expect(screen.queryByLabelText("CSV preview summary")).toBeNull();
    });
    expect(fileInput.value).toBe("");
    expect(screen.queryByText(/Selected file:/)).toBeNull();
  });

  it("disables available PINs after confirmation and replaces/refunds sold PINs only with a reason", async () => {
    const { post, api } = setupApi();
    renderPage(api);
    await screen.findByText("WA***01");

    fireEvent.click(
      within(screen.getByText("WA***01").closest("tr")).getByRole("button", {
        name: "Disable",
      }),
    );
    let dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Disable PIN" }),
    ).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Disable PIN" }),
    );
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/pin-stock/stock-1/disable",
        {},
        { auth: true },
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    const soldRow = screen.getByText("SO***01").closest("tr");
    fireEvent.click(within(soldRow).getByRole("button", { name: "Replace" }));
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Replace faulty PIN")).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Replace PIN" }),
    );
    expect(await within(dialog).findByText("Reason is required.")).toBeTruthy();
    expect(
      post.mock.calls.some(([url]) => url.endsWith("/replace")),
    ).toBe(false);

    fireEvent.change(within(dialog).getByLabelText("Reason"), {
      target: { value: "PIN does not work" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Replace PIN" }),
    );
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/pin-stock/stock-sold/replace",
        { reason: "PIN does not work" },
        { auth: true },
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(await screen.findByText(/replaced with a new PIN/i)).toBeTruthy();

    const soldRowAgain = screen.getByText("SO***01").closest("tr");
    fireEvent.click(within(soldRowAgain).getByRole("button", { name: "Refund" }));
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Refund faulty PIN")).toBeTruthy();
    expect(dialog.textContent).toMatch(/cannot be undone/i);
    fireEvent.change(within(dialog).getByLabelText("Reason"), {
      target: { value: "Customer reported invalid PIN" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Refund customer" }),
    );
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/pin-stock/stock-sold/refund",
        { reason: "Customer reported invalid PIN" },
        { auth: true },
      );
    });
    expect(
      await screen.findByText(/REFUND-ABC123/),
    ).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("surfaces replacement out-of-stock errors in the dialog", async () => {
    const outOfStock = Object.assign(
      new Error("No replacement PIN is available in stock for this service."),
      { status: 409, code: "OUT_OF_STOCK" },
    );
    const { post, api } = setupApi({
      items: [
        makeItem({
          id: "stock-sold",
          status: "sold",
          pinMasked: "SO***01",
          serialMasked: "SS***01",
          requestId: "request-1",
        }),
      ],
      postImpl: async (endpoint) => {
        if (endpoint.endsWith("/replace")) throw outOfStock;
        return { success: true };
      },
    });
    renderPage(api);
    await screen.findByText("SO***01");

    const soldRow = screen.getByText("SO***01").closest("tr");
    fireEvent.click(within(soldRow).getByRole("button", { name: "Replace" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Reason"), {
      target: { value: "Faulty PIN" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Replace PIN" }),
    );

    expect(
      await within(dialog).findByText(
        "No replacement PIN is available in stock for this service.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(post).toHaveBeenCalledWith(
      "/admin/pin-stock/stock-sold/replace",
      { reason: "Faulty PIN" },
      { auth: true },
    );
  });

  it("shows a low-stock warning and downloads an empty CSV template", async () => {
    const { api } = setupApi({
      counts: makeCounts({ available: 1, lowStockThreshold: 2 }),
      lowStockThreshold: 2,
    });
    const createObjectURL = vi.fn(() => "blob:pin-stock-template");
    const revokeObjectURL = vi.fn();
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    try {
      renderPage(api);
      await screen.findByText("WA***01");

      const warning = screen.getByLabelText("Low stock warning");
      expect(warning.textContent).toMatch(/Low stock/i);
      expect(warning.textContent).toContain("1");
      expect(warning.textContent).toContain("Checker PIN");

      fireEvent.click(
        screen.getByRole("button", { name: /Download CSV template/i }),
      );
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      const blob = createObjectURL.mock.calls[0][0];
      expect(blob.type).toContain("text/csv");
      expect(await readBlobText(blob)).toBe(
        "serviceId,pin,serial,batch,costPrice\n",
      );
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith(
        "blob:pin-stock-template",
      );

      fireEvent.change(screen.getByLabelText("Service"), {
        target: { value: "neco-token" },
      });
      expect(
        screen.getByText(/serial is optional for NECO PINs/i),
      ).toBeTruthy();
      expect(
        screen.getByText("serviceId,pin,serial,batch,costPrice"),
      ).toBeTruthy();
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
      clickSpy.mockRestore();
    }
  });
});
