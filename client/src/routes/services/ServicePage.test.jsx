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
