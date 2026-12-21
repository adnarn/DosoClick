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
import { maskFields } from "@/utils/mask";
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
    expect(namesFor("waec")).toEqual([
      "Checker PIN",
      "Result Check",
      "Verification PIN",
      "Verification",
    ]);
    expect(namesFor("neco")).toEqual([
      "Token",
      "Result Check",
      "e-Verify PIN",
      "e-Verification Token",
    ]);
    expect(namesFor("nbais")).toEqual(["Result Check"]);
    expect(namesFor("jamb")).toEqual([
      "Admission Status",
      "Admission Letter",
      "Original Result",
      "O'Level Upload",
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

  it("accepts valid and rejects invalid input for every requested service", () => {
    const serviceIds = [
      "waec-checker-pin",
      "waec-result-check",
      "waec-verification-pin",
      "waec-verification",
      "neco-token",
      "neco-result-check",
      "neco-everify-pin",
      "nbais-result-check",
      "jamb-admission-status",
      "jamb-admission-letter",
      "jamb-original-result",
      "jamb-olevel-upload",
      "nysc-services",
    ];
    const validValues = {
      deliveryEmail: "delivery@example.test",
      deliveryPhone: "08012345678",
      examNumber: "12345678",
      examYear: "2025",
      regNumber: "1234567890AB",
      phone: "08012345678",
      email: "student@example.test",
      verificationCode: "CODE1234",
      identifier: "NYSC12345",
    };
    const invalidValues = {
      email: "invalid",
      phone: "invalid",
      examNumber: "!",
      examNumber10: "!",
      year: "1800",
      choice: "invalid",
      token: "!",
    };

    for (const serviceId of serviceIds) {
      const service = getServiceById(serviceId);
      expect(service, serviceId).toBeTruthy();

      const validInputs = Object.fromEntries(
        service.inputs.map((field) => [
          field.name,
          field.options?.[0] ??
            (field.validation === "examNumber10"
              ? "0123456789"
              : validValues[field.name]),
        ]),
      );
      expect(validateServiceInputs(service.inputs, validInputs), serviceId).toEqual(
        {},
      );

      const invalidInputs = Object.fromEntries(
        service.inputs.map((field) => [
          field.name,
          invalidValues[field.validation] ?? "!",
        ]),
      );
      expect(
        Object.keys(validateServiceInputs(service.inputs, invalidInputs)).length,
        serviceId,
      ).toBeGreaterThan(0);
    }
  });

  it("fully redacts password fields in client-side masked summaries", () => {
    expect(
      maskFields(
        [{ name: "portalPassword", type: "password" }],
        { portalPassword: "password-sentinel-for-test" },
      ),
    ).toEqual({ portalPassword: "[REDACTED]" });
    expect(
      maskFields(
        [{ name: "secret", validation: "password" }],
        { secret: "password-sentinel-for-test" },
      ),
    ).toEqual({ secret: "[REDACTED]" });
    expect(
      maskFields(
        [{ name: "nin", sensitive: true }],
        { nin: "12345678901" },
      ),
    ).toEqual({ nin: "12*******01" });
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
        examNumber: "0123456789",
        examYear: "2025",
        examType: "WASSCE",
      }),
    ).toEqual({});
    const invalidWaec = validateServiceInputs(waecService.inputs, {
      examNumber: "!",
      examYear: "1800",
      examType: "UNKNOWN",
    });
    expect(invalidWaec).toHaveProperty("examNumber");
    expect(invalidWaec).toHaveProperty("examYear");
    expect(invalidWaec).toHaveProperty("examType");
  });

  it("applies role restrictions to services", () => {
    const teamService = getServiceById("team-management");
    expect(canAccessService(teamService, { role: "admin" })).toBe(true);
    expect(canAccessService(teamService, { role: "staff" })).toBe(true);
    expect(canAccessService(teamService, null)).toBe(false);
    expect(canAccessService(teamService, { role: "user" })).toBe(false);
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
