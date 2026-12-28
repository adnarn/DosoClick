import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import ApiContext from "@/contexts/ApiContext";
import { AuthContext } from "@/contexts/AuthContext";
import { getServiceById } from "@/config/services";
import {
  resetServiceAvailability,
  setServiceAvailability,
} from "@/config/serviceAvailability";
import ServicePage from "@/routes/services/ServicePage";
import ServiceUnavailablePage from "@/routes/services/ServiceUnavailablePage";
import { ServiceRoute } from "@/routes/serviceRoutes";

beforeEach(() => {
  resetServiceAvailability();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetServiceAvailability();
});

const makeApi = () => ({
  loading: false,
  error: null,
  mockMode: true,
  apiConfigured: false,
  get: vi.fn().mockResolvedValue({ balance: 50000 }),
  post: vi.fn().mockResolvedValue({ success: true }),
  put: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
});

const renderWithContexts = (api, ui, initialEntries = ["/"]) =>
  render(
    <ApiContext.Provider value={api}>
      <AuthContext.Provider
        value={{
          currentUser: { id: "user-1", role: "admin" },
          logout: vi.fn(),
          mockMode: true,
        }}
      >
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </AuthContext.Provider>
    </ApiContext.Provider>,
  );

describe("server-driven NIMC service availability", () => {
  it("keeps every NIMC service locked while server availability has not loaded", () => {
    const api = makeApi();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const service = getServiceById("nimc-nin-validation");

    renderWithContexts(api, <ServicePage service={service} />);

    expect(screen.getByText("Checking service availability...")).toBeTruthy();
    expect(screen.queryByText("Requires NIMC licence")).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
    expect(api.del).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("locks an unlisted NIMC service even when another NIMC service is enabled", () => {
    setServiceAvailability([
      {
        id: "nimc-nin-personalization",
        enabled: true,
        disabledReason: null,
      },
      {
        id: "nimc-nin-validation",
        enabled: false,
        disabledReason: "Requires NIMC licence",
      },
    ]);
    const api = makeApi();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const service = getServiceById("nimc-nin-validation");

    renderWithContexts(api, <ServicePage service={service} />);

    expect(screen.getByText("Requires NIMC licence")).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("allows exactly the NIMC service the server enables and loads its wallet", async () => {
    // NIN Validation, Mod Validation, and IPE Clearance are bulk pages; this
    // regular NIMC service exercises the same per-service server gate here.
    setServiceAvailability([
      {
        id: "nimc-nin-phone-verification",
        enabled: true,
        disabledReason: null,
      },
      {
        id: "nimc-nin-personalization",
        enabled: false,
        disabledReason: "Requires NIMC licence",
      },
    ]);
    const api = makeApi();
    const service = getServiceById("nimc-nin-phone-verification");

    renderWithContexts(api, <ServicePage service={service} />);

    expect(screen.queryByText("Requires NIMC licence")).toBeNull();
    expect(screen.getByLabelText("NIN")).toBeTruthy();

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith("/wallet");
    });
  });

  it("shows the loading state on a NIMC route instead of redirecting early", () => {
    const api = makeApi();
    const service = getServiceById("nimc-nin-validation");

    renderWithContexts(
      api,
      <Routes>
        <Route
          path={service.route}
          element={<ServiceRoute service={service} />}
        />
        <Route
          path="/service-unavailable"
          element={<ServiceUnavailablePage />}
        />
      </Routes>,
      [service.route],
    );

    expect(screen.getByText("Checking service availability...")).toBeTruthy();
    expect(screen.queryByText("Requires NIMC licence")).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });

  it("redirects unlisted NIMC routes to the notice page without requests", async () => {
    setServiceAvailability([
      {
        id: "nimc-nin-personalization",
        enabled: true,
        disabledReason: null,
      },
    ]);
    const api = makeApi();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const service = getServiceById("nimc-nin-validation");

    renderWithContexts(
      api,
      <Routes>
        <Route
          path={service.route}
          element={<ServiceRoute service={service} />}
        />
        <Route
          path="/service-unavailable"
          element={<ServiceUnavailablePage />}
        />
      </Routes>,
      [service.route],
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "NIN Validation" }),
      ).toBeTruthy();
    });
    expect(screen.getByText("Requires NIMC licence")).toBeTruthy();
    expect(
      screen.getByText(/No request was sent and no wallet debit can be made/i),
    ).toBeTruthy();
    expect(screen.getByText(/This NIMC service is locked on the server/i)).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("renders an enabled NIMC route through the custom bulk page", async () => {
    setServiceAvailability([
      {
        id: "nimc-nin-personalization",
        enabled: true,
        disabledReason: null,
        bulk: { enabled: true, maxIdsPerSubmission: 100, slipFee: 0 },
      },
    ]);
    const api = makeApi();
    api.get = vi.fn(async (endpoint) => {
      if (endpoint.startsWith("/bulk-jobs")) {
        return {
          success: true,
          jobs: [],
          stats: {},
          pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
        };
      }
      if (endpoint === "/wallet") return { balance: 50000 };
      return { success: true };
    });
    const service = getServiceById("nimc-nin-personalization");

    renderWithContexts(
      api,
      <Routes>
        <Route
          path={service.route}
          element={<ServiceRoute service={service} />}
        />
      </Routes>,
      [service.route],
    );

    expect(
      screen.getByRole("heading", { name: "NIN Personalization" }),
    ).toBeTruthy();
    await waitFor(() => {
      expect(
        api.get.mock.calls.some(([url]) => url.startsWith("/bulk-jobs")),
      ).toBe(true);
    });
  });
});
