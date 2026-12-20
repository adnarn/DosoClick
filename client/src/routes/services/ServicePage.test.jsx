import { describe, it, expect, vi, afterEach } from "vitest";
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
import { ApiProvider } from "@/contexts/ApiContext";
import { AuthContext } from "@/contexts/AuthContext";
import { getServiceById } from "@/config/services";
import ServicePage from "@/routes/services/ServicePage";
import {
  DEMO_WALLET,
  mockRequest,
  resetMockState,
} from "@/utils/mockApi";
import { formatNaira } from "@/utils/formatNaira";

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetMockState();
  vi.restoreAllMocks();
});

const renderService = (serviceId, apiOverride) => {
  const service = getServiceById(serviceId);
  const user = { role: "superadmin" };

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
    return render(<ApiContext.Provider value={apiOverride}>{ui}</ApiContext.Provider>);
  }

  return render(<ApiProvider>{ui}</ApiProvider>);
};

describe("Generic ServicePage form", () => {
  it("shows validation errors for an invalid NIN and does not open payment", async () => {
    renderService("nin-verification");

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

  it("confirms price, debits the mock wallet, returns a fake masked result and records history", async () => {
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
    expect(dialog.textContent).toContain("Confirm NIN Verification");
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

    const history = await mockRequest("/service-history");
    expect(history).toHaveLength(1);
    expect(history[0].serviceId).toBe("nin-verification");
    expect(history[0].inputs.nin).toBe("12*******01");
    expect(JSON.stringify(history)).not.toContain(rawNin);

    const wallet = await mockRequest("/wallet");
    expect(wallet.balance).toBe(DEMO_WALLET.balance - service.priceMock);

    const loggedOutput = [...consoleSpy.mock.calls, ...errorSpy.mock.calls]
      .flat()
      .join(" ");
    expect(loggedOutput).not.toContain(rawNin);
  });

  it("shows an error state when the wallet debit fails", async () => {
    const api = {
      loading: false,
      error: null,
      mockMode: true,
      apiConfigured: false,
      get: vi.fn().mockResolvedValue({ balance: 50000 }),
      post: vi.fn().mockRejectedValue(new Error("Wallet debit failed.")),
      put: vi.fn(),
      patch: vi.fn(),
      del: vi.fn(),
    };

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
    expect(alert.textContent).toContain("Wallet debit failed.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.post).toHaveBeenCalledWith("/wallet/debit", {
      amount: getServiceById("bvn-verification").priceMock,
      serviceId: "bvn-verification",
    });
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
