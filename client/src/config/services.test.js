import { describe, it, expect, afterEach, vi } from "vitest";

import {
  ALL_ROLES,
  canAccessService,
  categories,
  getServiceById,
  isNimcEnabled,
  isServiceAvailable,
  services,
} from "@/config/services";
import {
  fieldValidators,
  validateServiceInputs,
} from "@/config/serviceValidation";
import {
  PROVIDER_METHODS,
  executeProviderOperation,
  getProviderAdapter,
  resolveProviderMethod,
} from "@/services/providers";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("service catalogue config", () => {
  it("defines the required categories with unique ids and icons", () => {
    expect(categories.map((category) => category.label)).toEqual([
      "Identity Verification",
      "WAEC",
      "NECO",
      "NBAIS",
      "JAMB",
      "NYSC",
      "Data",
      "NIMC Services",
      "Account",
    ]);

    expect(new Set(categories.map((category) => category.id)).size).toBe(
      categories.length,
    );

    categories.forEach((category) => {
      expect(category.id).toBeTruthy();
      expect(category.label).toBeTruthy();
      expect(category.icon).toBeTruthy();
      expect(
        services.some((service) => service.category === category.id),
      ).toBe(true);
    });
  });

  it("gives every service all required fields with unique ids and routes", () => {
    const requiredFields = [
      "id",
      "category",
      "name",
      "description",
      "route",
      "icon",
      "priceMock",
      "inputs",
      "requiredRole",
      "providerKey",
      "enabled",
    ];

    const ids = new Set();
    const routes = new Set();

    services.forEach((service) => {
      requiredFields.forEach((field) => {
        expect(service).toHaveProperty(field);
      });

      expect(typeof service.id).toBe("string");
      expect(service.id.length).toBeGreaterThan(0);
      expect(typeof service.name).toBe("string");
      expect(typeof service.description).toBe("string");
      expect(service.route.startsWith("/")).toBe(true);
      expect(service.icon).toBeTruthy();
      expect(typeof service.priceMock).toBe("number");
      expect(service.priceMock).toBeGreaterThanOrEqual(0);
      expect(Array.isArray(service.inputs)).toBe(true);
      expect(typeof service.enabled).toBe("boolean");
      expect(typeof service.providerKey).toBe("string");
      expect(resolveProviderMethod(service.providerKey)).toBeTruthy();

      expect(categories.some((category) => category.id === service.category)).toBe(
        true,
      );

      if (Array.isArray(service.requiredRole)) {
        service.requiredRole.forEach((role) => {
          expect(ALL_ROLES).toContain(role);
        });
      } else {
        expect(["all", ...ALL_ROLES]).toContain(service.requiredRole);
      }

      expect(ids.has(service.id)).toBe(false);
      ids.add(service.id);

      expect(routes.has(service.route)).toBe(false);
      routes.add(service.route);

      service.inputs.forEach((input) => {
        expect(input.name).toBeTruthy();
        expect(input.label).toBeTruthy();
        expect(fieldValidators[input.validation]).toBeTypeOf("function");
        if (input.type === "select") {
          expect(Array.isArray(input.options)).toBe(true);
          expect(input.options.length).toBeGreaterThan(0);
        }
      });
    });
  });

  it("contains the services required for each category", () => {
    const namesFor = (categoryId) =>
      services
        .filter((service) => service.category === categoryId)
        .map((service) => service.name);

    expect(namesFor("identity")).toEqual([
      "NIN Verification",
      "BVN Verification",
      "Phone Number Verification",
    ]);
    expect(namesFor("waec")).toEqual(["Result Check", "Verification"]);
    expect(namesFor("neco")).toEqual(["Result Check", "e-Verification Token"]);
    expect(namesFor("nbais")).toEqual(["Result Check"]);
    expect(namesFor("jamb")).toEqual([
      "Admission Status",
      "Admission Letter",
      "Original Result",
      "Upload with Verification Code",
    ]);
    expect(namesFor("nysc")).toEqual(["NYSC Services"]);
    expect(namesFor("data")).toEqual(["Data Services"]);
    expect(namesFor("nimc")).toEqual([
      "NIN Personalization",
      "NIN Validation",
      "Mod Validation",
      "IPE Clearance",
    ]);
    expect(namesFor("account")).toEqual([
      "Wallet",
      "History",
      "Team Management",
      "Feedback",
    ]);
  });

  it("gates NIMC services behind VITE_ENABLE_NIMC_SERVICES", () => {
    const nimcServices = services.filter(
      (service) => service.category === "nimc",
    );

    vi.stubEnv("VITE_ENABLE_NIMC_SERVICES", "false");
    expect(isNimcEnabled()).toBe(false);
    nimcServices.forEach((service) => {
      expect(isServiceAvailable(service)).toBe(false);
    });
    expect(
      isServiceAvailable(getServiceById("nin-verification")),
    ).toBe(true);

    vi.stubEnv("VITE_ENABLE_NIMC_SERVICES", "true");
    expect(isNimcEnabled()).toBe(true);
    nimcServices.forEach((service) => {
      expect(isServiceAvailable(service)).toBe(true);
    });
  });

  it("validates NIN, BVN, phone, exam number and year inputs", () => {
    const ninService = getServiceById("nin-verification");
    expect(validateServiceInputs(ninService.inputs, { nin: "12345678901" })).toEqual(
      {},
    );
    expect(
      validateServiceInputs(ninService.inputs, { nin: "12345" }).nin,
    ).toMatch(/11-digit/);

    const bvnService = getServiceById("bvn-verification");
    expect(validateServiceInputs(bvnService.inputs, { bvn: "12345678901" })).toEqual(
      {},
    );
    expect(
      validateServiceInputs(bvnService.inputs, { bvn: "1234567890" }).bvn,
    ).toMatch(/11-digit BVN/);

    const phoneService = getServiceById("phone-verification");
    expect(
      validateServiceInputs(phoneService.inputs, { phone: "08012345678" }),
    ).toEqual({});
    expect(
      validateServiceInputs(phoneService.inputs, { phone: "12345" }).phone,
    ).toMatch(/phone number/i);

    const waecService = getServiceById("waec-result-check");
    expect(
      validateServiceInputs(waecService.inputs, {
        examNumber: "W1234567",
        year: "2025",
      }),
    ).toEqual({});
    const invalidWaec = validateServiceInputs(waecService.inputs, {
      examNumber: "!",
      year: "1800",
    });
    expect(invalidWaec).toHaveProperty("examNumber");
    expect(invalidWaec).toHaveProperty("year");
  });

  it("applies role restrictions to services", () => {
    const teamService = getServiceById("team-management");
    expect(canAccessService(teamService, { role: "superadmin" })).toBe(true);
    expect(canAccessService(teamService, { role: "arena_owner" })).toBe(true);
    expect(canAccessService(teamService, { role: "arena_manager" })).toBe(true);
    expect(
      canAccessService(teamService, { role: "arena_staff", staffRole: "manager" }),
    ).toBe(false);
    expect(canAccessService(teamService, null)).toBe(false);
    expect(canAccessService(teamService, { role: "arena_staff" })).toBe(false);
  });
});

describe("provider layer", () => {
  it("implements the full adapter interface on the mock adapter", async () => {
    const adapter = getProviderAdapter({ mockMode: true });
    PROVIDER_METHODS.forEach((method) => {
      expect(typeof adapter[method]).toBe("function");
    });

    const result = await executeProviderOperation(
      "identity.nin",
      { nin: "12345678901" },
      { mockMode: true },
    );

    expect(result.mock).toBe(true);
    expect(result.message).toMatch(/mock|not real/i);
    expect(result.reference).toMatch(/^MOCK-/);
    expect(JSON.stringify(result)).not.toContain("12345678901");
    expect(JSON.stringify(result)).toContain("12*******01");
  });

  it("rejects instead of faking results when mock mode is off", async () => {
    await expect(
      executeProviderOperation(
        "identity.bvn",
        { bvn: "12345678901" },
        { mockMode: false },
      ),
    ).rejects.toThrow(/not configured/i);
  });
});
