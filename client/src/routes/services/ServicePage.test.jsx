import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import ApiContext, { ApiProvider } from "@/contexts/ApiContext";
import { AuthContext } from "@/contexts/AuthContext";
import { ApiError } from "@/api/errors";
import { getServiceById } from "@/config/services";
import {
  resetServiceAvailability,
  setServiceAvailability,
} from "@/config/serviceAvailability";
import ServicePage from "@/routes/services/ServicePage";
import {
  DEMO_WALLET,
  mockRequest,
  resetMockState,
  setMockEnabledNimcServices,
  setMockPinStockCount,
} from "@/utils/mockApi";
import { formatNaira } from "@/utils/formatNaira";

beforeEach(() => {
  vi.stubEnv("VITE_USE_MOCK", "true");
  resetMockState();
  resetServiceAvailability();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetServiceAvailability();
  resetMockState();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const makeApi = (overrides = {}) => ({
  loading: false,
  error: null,
  mockMode: false,
  apiConfigured: true,
  apiBaseUrl: "http://127.0.0.1:4000/api",
  get: vi.fn((path) => {
    if (path === "/wallet") return Promise.resolve({ balance: 50000 });
    if (path === "/services") return Promise.resolve({ services: [] });
    return Promise.resolve({});
  }),
  post: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
  refreshTokens: vi.fn(),
  ...overrides,
});

const renderService = (serviceId, apiOverride) => {
  const service = getServiceById(serviceId);
  const user = { id: "user-1", role: "admin" };

  const ui = (
    <AuthContext.Provider
      value={{ currentUser: user, logout: vi.fn(), mockMode: true }}
    >
      <MemoryRouter>
        <ServicePage service={service} />
      </MemoryRouter>
    </AuthContext.Provider>
  );

  if (apiOverride) {
    return render(
      <ApiContext.Provider value={apiOverride}>{ui}</ApiContext.Provider>,
    );
  }

  return render(<ApiProvider>{ui}</ApiProvider>);
};

describe("Generic ServicePage form", () => {
  it("shows validation errors for an invalid NIN and does not open payment", async () => {
    renderService("nin-verification");

    expect(
      screen.getByText("You're charged only if the verification succeeds."),
    ).toBeTruthy();
    expect(
      screen.queryByText("Masked in confirmations, results and history."),
    ).toBeNull();

    fireEvent.change(screen.getByLabelText("NIN"), {
      target: { value: "12345" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to payment" }),
    );

    expect(
      await screen.findByText("Enter a valid 11-digit NIN."),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("submits through POST /services/:serviceId, displays masked result and server history", async () => {
    const consoleSpy = vi.spyOn(console, "log");
    const errorSpy = vi.spyOn(console, "error");
    const service = getServiceById("nin-verification");
    const rawNin = "12345678901";

    renderService("nin-verification");

    fireEvent.change(screen.getByLabelText("NIN"), {
      target: { value: rawNin },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to payment" }),
    );

    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Confirm NIN Verification V1");
    expect(dialog.textContent).toContain(formatNaira(service.priceMock));
    expect(dialog.textContent).toContain("12*******01");
    expect(dialog.textContent).not.toContain(rawNin);

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Pay & continue" }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          name: "Mock NIN verification result",
        }),
      ).toBeTruthy();
    });

    expect(screen.getByText("Mock result (demo only)")).toBeTruthy();
    expect(document.body.textContent).toContain("12*******01");
    expect(document.body.textContent).not.toContain(rawNin);
    const history = await mockRequest("/services/history");
    expect(history.entries).toHaveLength(1);
    expect(history.entries[0].serviceId).toBe("nin-verification");
    expect(history.entries[0].reference).toMatch(/^SRV-MOCK-/);
    expect(history.entries[0].providerReference).toMatch(/^MOCK-NIN-/);
    expect(history.entries[0].maskedInputs.nin).toBe("12*******01");
    expect(JSON.stringify(history)).not.toContain(rawNin);

    const table = await screen.findByRole("table");
    const requestRow = within(table)
      .getAllByRole("row")
      .find((row) => row.textContent.includes(history.entries[0].reference));
    expect(requestRow.textContent).toContain("Completed");

    const wallet = await mockRequest("/wallet");
    expect(wallet.balance).toBe(DEMO_WALLET.balance - service.priceMock);

    const loggedOutput = [...consoleSpy.mock.calls, ...errorSpy.mock.calls]
      .flat()
      .join(" ");
    expect(loggedOutput).not.toContain(rawNin);
  });

  it("refreshes service history to show a successful manual request as pending", async () => {
    setMockEnabledNimcServices(["nimc-nin-phone-verification"]);
    setServiceAvailability([
      {
        id: "nimc-nin-phone-verification",
        enabled: true,
        disabledReason: null,
      },
    ]);
    renderService("nimc-nin-phone-verification");
    await screen.findByText("No service requests yet.");

    expect(
      screen.getAllByText("Masked in confirmations, results and history."),
    ).toHaveLength(2);
    expect(
      screen.queryByText("You're charged only if the verification succeeds."),
    ).toBeNull();

    fireEvent.change(screen.getByLabelText("NIN"), {
      target: { value: "12345678901" },
    });
    fireEvent.change(screen.getByLabelText("Phone number"), {
      target: { value: "08012345678" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to payment" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Confirm Verify NIN with Phone Number");
    expect(dialog.textContent).toContain("12*******01");
    expect(dialog.textContent).toContain("08*******78");
    expect(dialog.textContent).not.toContain("12345678901");
    expect(dialog.textContent).not.toContain("08012345678");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Pay & continue" }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Request pending" }),
      ).toBeTruthy();
    });
    expect(
      screen.getAllByText(
        "Request submitted and awaiting staff/admin fulfilment.",
      ).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText(/Pending - awaiting staff\/admin fulfilment/i),
    ).toBeTruthy();
    expect(screen.queryByText("Request completed.")).toBeNull();

    const table = await screen.findByRole("table");
    const requestRow = within(table)
      .getAllByRole("row")
      .find((row) => row.textContent.includes("Verify NIN with Phone Number"));
    expect(requestRow.textContent).toContain("Pending");

    const requests = await mockRequest(
      "/services/nimc-nin-phone-verification/requests?page=1&limit=10",
    );
    expect(requests.requests).toHaveLength(1);
    expect(requests.requests[0].status).toBe("pending");
    expect(requests.requests[0].reference).toMatch(/^SRV-MOCK-/);
    expect(requests.requests[0].maskedInputs).toEqual({
      nin: "12*******01",
      phone: "08*******78",
    });
    expect(JSON.stringify(requests)).not.toContain("12345678901");
    expect(JSON.stringify(requests)).not.toContain("08012345678");
    expect(screen.getAllByText(requests.requests[0].reference).length).toBeGreaterThan(0);
    expect(requests.requests[0].message).toBe(
      "Request submitted and awaiting staff/admin fulfilment.",
    );
  });

  it("sends a fresh Idempotency-Key per submit and handles 402 insufficient balance", async () => {
    const api = makeApi({
      post: vi.fn().mockRejectedValue(
        new ApiError({
          status: 402,
          code: "INSUFFICIENT_BALANCE",
          message: "Insufficient wallet balance.",
        }),
      ),
    });

    renderService("bvn-verification", api);

    fireEvent.change(screen.getByLabelText("BVN"), {
      target: { value: "12345678901" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to payment" }),
    );

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Pay & continue" }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Insufficient wallet balance");
    expect(screen.getByRole("link", { name: /go to wallet/i }).getAttribute("href")).toBe("/wallet");
    expect(api.post).toHaveBeenCalledWith(
      "/services/bvn-verification",
      { inputs: { bvn: "12345678901" } },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    );

    const firstKey = api.post.mock.calls[0][2].idempotencyKey;
    expect(firstKey.length).toBeGreaterThan(5);

    fireEvent.click(
      screen.getByRole("button", { name: "Continue to payment" }),
    );
    const secondDialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(secondDialog).getByRole("button", { name: "Pay & continue" }),
    );
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(api.post.mock.calls[1][2].idempotencyKey).not.toBe(firstKey);
  });

  it("handles 403 licence/role errors clearly", async () => {
    const api = makeApi({
      post: vi.fn().mockRejectedValue(
        new ApiError({
          status: 403,
          code: "NIMC_LICENCE_REQUIRED",
          message: "Requires NIMC licence. NIMC Services are disabled.",
        }),
      ),
    });

    renderService("nin-verification", api);
    fireEvent.change(screen.getByLabelText("NIN"), {
      target: { value: "12345678901" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Pay & continue" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Requires NIMC licence");
  });

  it("maps 422 server validation errors back onto the form fields", async () => {
    const api = makeApi({
      post: vi.fn().mockRejectedValue(
        new ApiError({
          status: 422,
          code: "VALIDATION_ERROR",
          message: "Please check the submitted details.",
          details: { fields: { nin: "Server rejected this NIN format." } },
        }),
      ),
    });

    renderService("nin-verification", api);
    fireEvent.change(screen.getByLabelText("NIN"), {
      target: { value: "12345678901" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Pay & continue" }));

    expect(
      await screen.findByText("Server rejected this NIN format."),
    ).toBeTruthy();
  });

  it("shows automatic refund notice when the provider fails (502)", async () => {
    const api = makeApi({
      post: vi.fn().mockRejectedValue(
        new ApiError({
          status: 502,
          code: "PROVIDER_FAILED",
          message: "Provider request failed. Your wallet has been refunded.",
          data: {
            refunded: true,
            refundReference: "REFUND-abc123",
            requestedAmount: 1000,
            balance: 50000,
          },
        }),
      ),
    });

    renderService("nin-verification", api);
    fireEvent.change(screen.getByLabelText("NIN"), {
      target: { value: "12345678901" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Pay & continue" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Provider failed — wallet refunded");
    expect(alert.textContent).toContain("REFUND-abc123");
    expect(alert.textContent).toContain(formatNaira(1000));
  });

  it("disables submit button while request is pending to prevent double clicks", async () => {
    let resolvePost;
    const postPromise = new Promise((resolve) => {
      resolvePost = resolve;
    });
    const api = makeApi({ post: vi.fn().mockReturnValue(postPromise) });

    renderService("nin-verification", api);
    fireEvent.change(screen.getByLabelText("NIN"), {
      target: { value: "12345678901" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));

    const dialog = await screen.findByRole("dialog");
    const payButton = within(dialog).getByRole("button", {
      name: "Pay & continue",
    });
    fireEvent.click(payButton);
    fireEvent.click(payButton);

    expect(api.post).toHaveBeenCalledTimes(1);
    expect(payButton.disabled).toBe(true);

    resolvePost({
      success: true,
      serviceName: "NIN Verification",
      status: "completed",
      amount: 1000,
      balance: 49000,
      reference: "MOCK-NIN-0001",
      maskedInputs: { nin: "12*******01" },
      result: { mock: true, title: "Mock NIN verification result", message: "Mock only." },
    });

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Mock NIN verification result" }),
      ).toBeTruthy();
    });
  });

  it("reuses the same Idempotency-Key when retrying after a timeout or 5xx error", async () => {
    const abortError = new Error("The operation was aborted.");
    abortError.name = "AbortError";

    const api = makeApi({
      post: vi
        .fn()
        .mockRejectedValueOnce(abortError)
        .mockRejectedValueOnce(
          new ApiError({
            status: 503,
            code: "SERVICE_UNAVAILABLE",
            message: "Temporarily unavailable.",
          }),
        )
        .mockResolvedValueOnce({
          success: true,
          serviceName: "NIN Verification",
          status: "completed",
          amount: 1000,
          balance: 49000,
          reference: "MOCK-NIN-0001",
          maskedInputs: { nin: "12*******01" },
          result: {
            mock: true,
            title: "Mock NIN verification result",
            message: "Mock only.",
          },
        }),
    });

    renderService("nin-verification", api);
    fireEvent.change(screen.getByLabelText("NIN"), {
      target: { value: "12345678901" },
    });

    // First attempt times out
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Pay & continue",
      }),
    );
    const timeoutAlert = await screen.findByRole("alert");
    expect(timeoutAlert.textContent).toContain("Request timed out");
    const firstKey = api.post.mock.calls[0][2].idempotencyKey;
    expect(firstKey).toBeTruthy();

    // Retry sends the same key and gets a 503
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Pay & continue",
      }),
    );
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(api.post.mock.calls[1][2].idempotencyKey).toBe(firstKey);

    // Next retry sends the same key and succeeds
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Pay & continue",
      }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Mock NIN verification result" }),
      ).toBeTruthy();
    });
    expect(api.post).toHaveBeenCalledTimes(3);
    expect(api.post.mock.calls[2][2].idempotencyKey).toBe(firstKey);
  });

  it("generates a new Idempotency-Key when the user edits an input after a failure", async () => {
    const api = makeApi({
      post: vi
        .fn()
        .mockRejectedValueOnce(
          new ApiError({
            status: 0,
            code: "NETWORK_ERROR",
            message: "Unable to reach the server. Please try again.",
          }),
        )
        .mockResolvedValueOnce({
          success: true,
          serviceName: "NIN Verification",
          status: "completed",
          amount: 1000,
          balance: 49000,
          reference: "MOCK-NIN-0002",
          maskedInputs: { nin: "98*******10" },
          result: {
            mock: true,
            title: "Mock NIN verification result",
            message: "Mock only.",
          },
        }),
    });

    renderService("nin-verification", api);
    const ninInput = screen.getByLabelText("NIN");
    fireEvent.change(ninInput, { target: { value: "12345678901" } });

    // First attempt fails with a network error (key retained)
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Pay & continue",
      }),
    );
    await screen.findByRole("alert");
    const firstKey = api.post.mock.calls[0][2].idempotencyKey;

    // User edits the NIN input -> next submit must use a new key
    fireEvent.change(ninInput, { target: { value: "98765432110" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Pay & continue",
      }),
    );

    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    const secondKey = api.post.mock.calls[1][2].idempotencyKey;
    expect(secondKey).not.toBe(firstKey);
  });

  it("renders select fields and validates required choices for Data Services", async () => {
    renderService("data-services");

    fireEvent.change(screen.getByLabelText("Phone number"), {
      target: { value: "08012345678" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to payment" }),
    );

    expect(await screen.findByText("Network is required.")).toBeTruthy();
    expect(screen.getByText("Data bundle is required.")).toBeTruthy();
  });
});

describe("Stock PIN services", () => {
  const confirmPurchase = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Buy PIN" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Pay & continue" }),
    );
    return dialog;
  };

  it("shows price, wallet balance and the PIN hint without delivery inputs", async () => {
    const service = getServiceById("waec-checker-pin");
    renderService("waec-checker-pin");
    await screen.findByText("No service requests yet.");

    const buyButton = screen.getByRole("button", { name: "Buy PIN" });
    expect(buyButton.previousElementSibling?.textContent).toBe(
      "Your PIN appears below after payment",
    );
    expect(buyButton.previousElementSibling?.tagName).toBe("P");
    expect(screen.queryByLabelText("Delivery email")).toBeNull();
    expect(screen.queryByLabelText("Delivery phone")).toBeNull();
    expect(screen.getByText("Service price")).toBeTruthy();
    expect(screen.getByText(formatNaira(service.priceMock))).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText(formatNaira(DEMO_WALLET.balance))).toBeTruthy();
    });
  });

  it("delivers a WAEC stock PIN instantly with reveal and copy controls and keeps it in history", async () => {
    const service = getServiceById("waec-checker-pin");
    const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
    const originalClipboard = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: clipboard,
    });

    try {
      renderService("waec-checker-pin");
      await screen.findByText("No service requests yet.");
      await confirmPurchase();

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: "Your PIN is ready" }),
        ).toBeTruthy();
      });
      expect(screen.queryByText(/awaiting staff\/admin/i)).toBeNull();
      expect(
        screen.queryByText(/Pending - awaiting staff\/admin fulfilment/i),
      ).toBeNull();

      const wallet = await mockRequest("/wallet");
      expect(wallet.balance).toBe(DEMO_WALLET.balance - service.priceMock);

      const list = await mockRequest(
        "/services/waec-checker-pin/requests?page=1&limit=10",
      );
      expect(list.requests).toHaveLength(1);
      expect(list.requests[0].status).toBe("completed");
      expect(list.requests[0].hasResult).toBe(true);
      expect(list.requests[0].message).toBe("PIN ready");
      const reference = list.requests[0].reference;

      const revealResponse = await mockRequest(
        `/requests/${reference}/pin`,
      );
      expect(revealResponse.pin).toMatch(/^WCHK-DEMO-/);
      expect(revealResponse.serial).toMatch(/^WSER-DEMO-/);
      const cardBlob = await mockRequest(`/requests/${reference}/pin-card`, {
        responseType: "blob",
      });
      expect(cardBlob.type).toBe("application/pdf");
      expect(cardBlob.size).toBeGreaterThan(0);

      const resultSection = screen
        .getByRole("heading", { name: "Your PIN is ready" })
        .closest("section");
      expect(
        within(resultSection).getByRole("button", { name: "View card" }),
      ).toBeTruthy();
      expect(
        within(resultSection).getByRole("button", { name: "Download PDF" }),
      ).toBeTruthy();
      fireEvent.click(
        within(resultSection).getByRole("button", { name: "Reveal PIN" }),
      );
      expect(
        await within(resultSection).findByText(revealResponse.pin),
      ).toBeTruthy();
      expect(
        within(resultSection).getByText(revealResponse.serial),
      ).toBeTruthy();
      fireEvent.click(
        within(resultSection).getByRole("button", {
          name: "Copy PIN details",
        }),
      );
      await waitFor(() => {
        expect(clipboard.writeText).toHaveBeenCalledWith(
          `Serial: ${revealResponse.serial}\nPIN: ${revealResponse.pin}`,
        );
      });

      const table = await screen.findByRole("table");
      const requestRow = within(table)
        .getAllByRole("row")
        .find((row) => row.textContent.includes(reference));
      expect(requestRow).toBeTruthy();
      expect(requestRow.textContent).toContain("Completed");
      expect(requestRow.textContent).toContain("PIN ready");
      expect(
        within(requestRow).getByRole("button", { name: "View card" }),
      ).toBeTruthy();
      expect(
        within(requestRow).getByRole("button", { name: "Download PDF" }),
      ).toBeTruthy();

      fireEvent.click(
        within(requestRow).getByRole("button", { name: "Reveal PIN" }),
      );
      expect(
        await within(requestRow).findByText(revealResponse.pin),
      ).toBeTruthy();

      const history = await mockRequest("/services/history");
      expect(history.entries[0].serviceId).toBe("waec-checker-pin");
      expect(JSON.stringify(history)).not.toContain(revealResponse.pin);
      expect(JSON.stringify(history)).not.toContain(revealResponse.serial);
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, "clipboard", originalClipboard);
      } else {
        delete navigator.clipboard;
      }
    }
  });

  it("reveals and copies a NECO token without a serial", async () => {
    const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
    const originalClipboard = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: clipboard,
    });

    try {
      renderService("neco-token");
      await screen.findByText("No service requests yet.");
      await confirmPurchase();

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: "Your PIN is ready" }),
        ).toBeTruthy();
      });
      const resultSection = screen
        .getByRole("heading", { name: "Your PIN is ready" })
        .closest("section");
      fireEvent.click(
        within(resultSection).getByRole("button", { name: "Reveal PIN" }),
      );
      const pinValue = await within(resultSection).findByText(
        /^NECO-TK-DEMO-/,
      );
      expect(within(resultSection).queryByText("Serial:")).toBeNull();
      fireEvent.click(
        within(resultSection).getByRole("button", {
          name: "Copy PIN details",
        }),
      );
      await waitFor(() => {
        expect(clipboard.writeText).toHaveBeenCalledWith(
          `PIN: ${pinValue.textContent}`,
        );
      });
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, "clipboard", originalClipboard);
      } else {
        delete navigator.clipboard;
      }
    }
  });

  it("shows Out of stock with no charge and no history when stock is empty", async () => {
    setMockPinStockCount("waec-checker-pin", 0);
    renderService("waec-checker-pin");
    await screen.findByText("No service requests yet.");
    await confirmPurchase();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Out of stock");
    expect(alert.textContent).toMatch(/no charge was made/i);
    expect(screen.queryByText(/awaiting staff\/admin/i)).toBeNull();
    expect(
      screen.queryByRole("heading", { name: "Your PIN is ready" }),
    ).toBeNull();

    const wallet = await mockRequest("/wallet");
    expect(wallet.balance).toBe(DEMO_WALLET.balance);
    const transactions = await mockRequest("/wallet/transactions");
    expect(transactions.transactions).toHaveLength(3);
    const requests = await mockRequest(
      "/services/waec-checker-pin/requests?page=1&limit=10",
    );
    expect(requests.requests).toHaveLength(0);
    const history = await mockRequest("/services/history");
    expect(history.entries).toHaveLength(0);
  });

  it("reveals the PIN returned inline on a successful retry without another API call", async () => {
    const abortError = new Error("The operation was aborted.");
    abortError.name = "AbortError";
    const api = makeApi({
      post: vi
        .fn()
        .mockRejectedValueOnce(abortError)
        .mockResolvedValueOnce({
          success: true,
          requestId: "req-pin-1",
          serviceId: "waec-checker-pin",
          serviceName: "Checker PIN",
          status: "completed",
          amount: 3500,
          balance: 46500,
          reference: "SRV-PIN-0001",
          maskedInputs: {},
          result: {
            type: "pin",
            title: "PIN ready",
            pin: "WAEC-RAW-PIN-123",
            serial: "WAEC-RAW-SERIAL-456",
          },
        }),
    });

    renderService("waec-checker-pin", api);

    await confirmPurchase();
    const timeoutAlert = await screen.findByRole("alert");
    expect(timeoutAlert.textContent).toContain("Request timed out");
    const firstKey = api.post.mock.calls[0][2].idempotencyKey;
    expect(firstKey).toBeTruthy();

    await confirmPurchase();
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Your PIN is ready" }),
      ).toBeTruthy();
    });
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.post.mock.calls[1][2].idempotencyKey).toBe(firstKey);

    const revealCallsBefore = api.get.mock.calls.filter(([path]) =>
      path.startsWith("/requests/"),
    ).length;
    const resultSection = screen
      .getByRole("heading", { name: "Your PIN is ready" })
      .closest("section");
    fireEvent.click(
      within(resultSection).getByRole("button", { name: "Reveal PIN" }),
    );
    expect(
      await within(resultSection).findByText("WAEC-RAW-PIN-123"),
    ).toBeTruthy();
    expect(
      within(resultSection).getByText("WAEC-RAW-SERIAL-456"),
    ).toBeTruthy();
    const revealCallsAfter = api.get.mock.calls.filter(([path]) =>
      path.startsWith("/requests/"),
    ).length;
    expect(revealCallsAfter).toBe(revealCallsBefore);
  });

  it("buys multiple stock PINs with quantity pricing, confirmation, reveal, copy, card and history", async () => {
    const service = getServiceById("waec-checker-pin");
    const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
    const originalClipboard = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: clipboard,
    });

    try {
      renderService("waec-checker-pin");
      await screen.findByText("No service requests yet.");

      fireEvent.change(screen.getByLabelText("Quantity"), {
        target: { value: "3" },
      });
      expect(screen.getByRole("button", { name: "Buy PINs" })).toBeTruthy();
      expect(
        screen.getByText(formatNaira(service.priceMock * 3)),
      ).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Buy PINs" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Quantity")).toBeTruthy();
      expect(within(dialog).getByText("3 PINs")).toBeTruthy();
      expect(within(dialog).getByText("Price per PIN")).toBeTruthy();
      expect(
        within(dialog).getByText(formatNaira(service.priceMock)),
      ).toBeTruthy();
      expect(
        within(dialog).getByText(formatNaira(service.priceMock * 3)),
      ).toBeTruthy();
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Pay & continue" }),
      );

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: "Your PINs are ready" }),
        ).toBeTruthy();
      });

      const wallet = await mockRequest("/wallet");
      expect(wallet.balance).toBe(
        DEMO_WALLET.balance - service.priceMock * 3,
      );
      const list = await mockRequest(
        "/services/waec-checker-pin/requests?page=1&limit=10",
      );
      expect(list.requests).toHaveLength(1);
      expect(list.requests[0].quantity).toBe(3);
      const reference = list.requests[0].reference;

      const revealResponse = await mockRequest(`/requests/${reference}/pin`);
      expect(revealResponse.pins).toHaveLength(3);
      expect(
        revealResponse.pins.every((entry) => /^WCHK-DEMO-/.test(entry.pin)),
      ).toBe(true);
      const cardBlob = await mockRequest(`/requests/${reference}/pin-card`, {
        responseType: "blob",
      });
      expect(cardBlob.type).toBe("application/pdf");
      const cardText = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(cardBlob);
      });
      expect(cardText).toMatch(/\/Count\s+3/);
      expect(cardText).toContain("CARD 1 OF 3");
      expect(cardText).toContain("CARD 3 OF 3");

      const resultSection = screen
        .getByRole("heading", { name: "Your PINs are ready" })
        .closest("section");
      expect(within(resultSection).getByText(/keep each PIN/i)).toBeTruthy();
      fireEvent.click(
        within(resultSection).getByRole("button", { name: "Reveal PINs" }),
      );
      expect(
        await within(resultSection).findByText("PIN 1"),
      ).toBeTruthy();
      expect(within(resultSection).getByText("PIN 2")).toBeTruthy();
      expect(within(resultSection).getByText("PIN 3")).toBeTruthy();
      for (const entry of revealResponse.pins) {
        expect(within(resultSection).getByText(entry.pin)).toBeTruthy();
        expect(within(resultSection).getByText(entry.serial)).toBeTruthy();
      }

      fireEvent.click(
        within(resultSection).getByRole("button", {
          name: "Copy PIN details",
        }),
      );
      await waitFor(() => {
        expect(clipboard.writeText).toHaveBeenCalledTimes(1);
      });
      const copied = clipboard.writeText.mock.calls[0][0];
      expect(copied).toContain("PIN 1:\nSerial: ");
      expect(copied).toContain("\nPIN 2:\nSerial: ");
      expect(copied).toContain("\nPIN 3:\nSerial: ");
      for (const entry of revealResponse.pins) {
        expect(copied).toContain(entry.pin);
        expect(copied).toContain(entry.serial);
      }

      const table = await screen.findByRole("table");
      const requestRow = within(table)
        .getAllByRole("row")
        .find((row) => row.textContent.includes(reference));
      expect(requestRow.textContent).toContain("3 PINs");
      expect(
        within(requestRow).getByRole("button", { name: "Reveal PINs" }),
      ).toBeTruthy();
      expect(
        within(requestRow).getByRole("button", { name: "View card" }),
      ).toBeTruthy();

      const history = await mockRequest("/services/history");
      expect(history.entries[0].quantity).toBe(3);
      expect(JSON.stringify(history)).not.toContain(revealResponse.pins[0].pin);
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, "clipboard", originalClipboard);
      } else {
        delete navigator.clipboard;
      }
    }
  });

  it("validates the PIN quantity before opening confirmation", async () => {
    renderService("waec-checker-pin");
    await screen.findByText("No service requests yet.");

    const quantityInput = screen.getByLabelText("Quantity");
    for (const value of ["0", "21", "2.5", ""]) {
      fireEvent.change(quantityInput, { target: { value } });
      fireEvent.click(screen.getByRole("button", { name: "Buy PIN" }));
      expect(
        await screen.findByText(
          "Enter a whole number between 1 and 20.",
        ),
      ).toBeTruthy();
      expect(screen.queryByRole("dialog")).toBeNull();
    }

    fireEvent.change(quantityInput, { target: { value: "2" } });
    expect(screen.getByRole("button", { name: "Buy PINs" })).toBeTruthy();
    expect(
      screen.queryByText("Enter a whole number between 1 and 20."),
    ).toBeNull();
  });

  it("shows Out of stock with no charge when fewer PINs are available than requested", async () => {
    const service = getServiceById("waec-checker-pin");
    setMockPinStockCount("waec-checker-pin", 2);
    renderService("waec-checker-pin");
    await screen.findByText("No service requests yet.");

    fireEvent.change(screen.getByLabelText("Quantity"), {
      target: { value: "3" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Buy PINs" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Pay & continue" }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Out of stock");
    expect(alert.textContent).toMatch(/no charge was made/i);
    expect(
      screen.queryByRole("heading", { name: "Your PINs are ready" }),
    ).toBeNull();
    expect(screen.getByText("Service price")).toBeTruthy();
    expect(screen.getByText(formatNaira(service.priceMock))).toBeTruthy();
    const wallet = await mockRequest("/wallet");
    expect(wallet.balance).toBe(DEMO_WALLET.balance);
    const history = await mockRequest("/services/history");
    expect(history.entries).toHaveLength(0);
  });

  it("posts quantity to the service endpoint and renders inline multi-PIN results", async () => {
    const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
    const originalClipboard = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: clipboard,
    });
    const api = makeApi({
      post: vi.fn().mockResolvedValue({
        success: true,
        requestId: "req-pin-multi",
        serviceId: "neco-token",
        serviceName: "Result Token",
        status: "completed",
        amount: 6000,
        quantity: 2,
        balance: 44000,
        reference: "SRV-PIN-MULTI-1",
        maskedInputs: {},
        result: {
          type: "pin",
          title: "PIN ready",
          quantity: 2,
          pins: [
            { pin: "NECO-TOKEN-ONE" },
            { pin: "NECO-TOKEN-TWO" },
          ],
        },
      }),
    });

    try {
      renderService("neco-token", api);
      await waitFor(() => {
        expect(api.get).toHaveBeenCalled();
      });
      fireEvent.change(screen.getByLabelText("Quantity"), {
        target: { value: "2" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Buy PINs" }));
      const dialog = await screen.findByRole("dialog");
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Pay & continue" }),
      );

      await waitFor(() => {
        expect(api.post).toHaveBeenCalledTimes(1);
      });
      expect(api.post.mock.calls[0][0]).toBe("/services/neco-token");
      expect(api.post.mock.calls[0][1]).toEqual({
        inputs: {},
        quantity: 2,
      });
      expect(api.post.mock.calls[0][2].idempotencyKey).toBeTruthy();

      expect(
        await screen.findByRole("heading", { name: "Your PINs are ready" }),
      ).toBeTruthy();
      const resultSection = screen
        .getByRole("heading", { name: "Your PINs are ready" })
        .closest("section");
      fireEvent.click(
        within(resultSection).getByRole("button", { name: "Reveal PINs" }),
      );
      expect(
        await within(resultSection).findByText("NECO-TOKEN-ONE"),
      ).toBeTruthy();
      expect(
        within(resultSection).getByText("NECO-TOKEN-TWO"),
      ).toBeTruthy();
      expect(
        api.get.mock.calls.filter(([path]) =>
          path.startsWith("/requests/"),
        ),
      ).toHaveLength(0);

      fireEvent.click(
        within(resultSection).getByRole("button", {
          name: "Copy PIN details",
        }),
      );
      await waitFor(() => {
        expect(clipboard.writeText).toHaveBeenCalledWith(
          "PIN 1:\nPIN: NECO-TOKEN-ONE\n\nPIN 2:\nPIN: NECO-TOKEN-TWO",
        );
      });
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, "clipboard", originalClipboard);
      } else {
        delete navigator.clipboard;
      }
    }
  });

  it("keeps legacy delivery details visible on a replayed stock PIN result", async () => {
    const api = makeApi({
      post: vi.fn().mockResolvedValue({
        success: true,
        requestId: "req-pin-legacy",
        serviceId: "waec-checker-pin",
        serviceName: "Checker PIN",
        status: "completed",
        amount: 3500,
        balance: 46500,
        reference: "SRV-PIN-LEGACY",
        maskedInputs: {
          deliveryEmail: "bu***@example.test",
          deliveryPhone: "08*******78",
        },
        result: {
          type: "pin",
          title: "PIN ready",
          pin: "LEGACY-PIN-123",
          serial: "LEGACY-SERIAL-456",
        },
      }),
    });

    renderService("waec-checker-pin", api);
    await confirmPurchase();

    expect(
      await screen.findByRole("heading", { name: "Your PIN is ready" }),
    ).toBeTruthy();
    expect(screen.getByText("Delivery Email")).toBeTruthy();
    expect(screen.getByText("bu***@example.test")).toBeTruthy();
    expect(screen.getByText("Delivery Phone")).toBeTruthy();
    expect(screen.getByText("08*******78")).toBeTruthy();
  });
});
