import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import ApiContext from "@/contexts/ApiContext";
import { AuthContext } from "@/contexts/AuthContext";
import { getServiceById } from "@/config/services";
import ServicePage from "@/routes/services/ServicePage";
import ServiceUnavailablePage from "@/routes/services/ServiceUnavailablePage";
import { ServiceRoute } from "@/routes/serviceRoutes";

beforeEach(() => {
  vi.stubEnv("VITE_ENABLE_NIMC_SERVICES", "false");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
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
          currentUser: { role: "superadmin" },
          logout: vi.fn(),
          mockMode: true,
        }}
      >
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </AuthContext.Provider>
    </ApiContext.Provider>,
  );

describe("NIMC service flag gating", () => {
  it("fires no API or fetch requests when the flag is off", () => {
    const api = makeApi();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const service = getServiceById("nimc-nin-validation");

    renderWithContexts(api, <ServicePage service={service} />);

    expect(screen.getByText("Requires NIMC licence")).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
    expect(api.del).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("redirects disabled NIMC routes to the notice page without requests", async () => {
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
      screen.getByText(/No request was sent and no API call can be made/i),
    ).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("allows NIMC services to load when the flag is enabled", async () => {
    vi.stubEnv("VITE_ENABLE_NIMC_SERVICES", "true");
    const api = makeApi();
    const service = getServiceById("nimc-nin-validation");

    renderWithContexts(api, <ServicePage service={service} />);

    expect(screen.queryByText("Requires NIMC licence")).toBeNull();
    expect(screen.getByLabelText("NIN")).toBeTruthy();

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith("/wallet");
    });
  });
});
