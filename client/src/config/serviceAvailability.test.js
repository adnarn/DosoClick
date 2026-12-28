import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getServiceAvailabilitySnapshot,
  loadServiceAvailability,
  resetServiceAvailability,
  setServiceAvailability,
} from "./serviceAvailability";
import { getDisabledReason, isServiceAvailable } from "./services";
import { getServiceById } from "./services";

afterEach(() => {
  resetServiceAvailability();
  vi.restoreAllMocks();
});

describe("service availability store", () => {
  it("loads services from GET /services once for concurrent callers and caches the result", async () => {
    const get = vi.fn().mockResolvedValue({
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
            slipFee: 250,
          },
        },
        {
          id: "nimc-nin-validation",
          name: "NIN Validation",
          enabled: false,
          disabledReason: "Requires NIMC licence",
        },
      ],
    });

    const [first, second] = await Promise.all([
      loadServiceAvailability(get),
      loadServiceAvailability(get),
    ]);

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("/services");
    expect(first).toBe(second);
    expect(first.loaded).toBe(true);
    expect(first.loading).toBe(false);
    expect(first.services["nimc-nin-personalization"]).toMatchObject({
      enabled: true,
      price: 5000,
      bulk: { slipFee: 250, maxIdsPerSubmission: 100 },
    });
    expect(first.services["nimc-nin-validation"]).toMatchObject({
      enabled: false,
      disabledReason: "Requires NIMC licence",
    });

    const cached = await loadServiceAvailability(get);
    expect(cached).toBe(first);
    expect(get).toHaveBeenCalledTimes(1);

    await loadServiceAvailability(get, { force: true });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("keeps NIMC services locked until the server lists them", async () => {
    const personalization = getServiceById("nimc-nin-personalization");
    const validation = getServiceById("nimc-nin-validation");

    expect(isServiceAvailable(personalization)).toBe(false);
    expect(getDisabledReason(validation)).toBe("Requires NIMC licence");

    setServiceAvailability([
      {
        id: "nimc-nin-personalization",
        enabled: true,
        disabledReason: null,
      },
    ]);

    const snapshot = getServiceAvailabilitySnapshot();
    expect(snapshot.loaded).toBe(true);
    expect(isServiceAvailable(personalization, snapshot)).toBe(true);
    expect(isServiceAvailable(validation, snapshot)).toBe(false);
    expect(getDisabledReason(validation, snapshot)).toBe("Requires NIMC licence");
  });

  it("records the error and leaves NIMC services locked when loading fails", async () => {
    const get = vi.fn().mockRejectedValue(new Error("Network unavailable"));

    const state = await loadServiceAvailability(get);

    expect(state.loaded).toBe(true);
    expect(state.loading).toBe(false);
    expect(state.error).toBe("Network unavailable");
    expect(isServiceAvailable(getServiceById("nimc-nin-personalization"), state)).toBe(
      false,
    );
  });

  it("resets back to the locked default state", () => {
    setServiceAvailability([{ id: "nimc-nin-validation", enabled: true }]);
    expect(getServiceAvailabilitySnapshot().loaded).toBe(true);

    resetServiceAvailability();
    const snapshot = getServiceAvailabilitySnapshot();
    expect(snapshot.loaded).toBe(false);
    expect(snapshot.services).toEqual({});
  });
});
