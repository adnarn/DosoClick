import fs from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";

import { loadConfig } from "../src/config/env.js";
import {
  getServiceById,
  isNimcService,
  isServiceEnabled,
} from "../src/config/catalogue.js";
import {
  PROVIDER_METHODS,
  createProviderAdapter,
} from "../src/providers/base.js";
import {
  executeProviderOperation,
  getProviderAdapter,
  getProviderEnvConfig,
} from "../src/providers/index.js";
import mockAdapter from "../src/providers/mockAdapter.js";
import { unconfiguredImplementations } from "../src/providers/unconfiguredAdapter.js";
import { hashSensitiveValue, hashServiceInputs } from "../src/utils/hash.js";
import { createLogger } from "../src/utils/logger.js";
import { maskIdentifier, maskServiceInputs } from "../src/utils/mask.js";
import { redactForLog, redactString } from "../src/utils/redact.js";
import { baseTestEnv } from "./helpers.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("masking and salted hashes", () => {
  it("masks identifiers consistently without keeping raw values", () => {
    expect(maskIdentifier("12345678901")).toBe("12*******01");
    expect(maskIdentifier("08012345678")).toBe("08*******78");
    expect(maskIdentifier("1234")).toBe("****");
    expect(maskIdentifier("")).toBe("");

    const masked = maskServiceInputs(
      [
        { name: "nin", sensitive: true },
        { name: "network", sensitive: false },
      ],
      { nin: "12345678901", network: "MTN" },
    );
    expect(masked).toEqual({ nin: "12*******01", network: "MTN" });
  });

  it("produces deterministic salted hashes for duplicate detection", () => {
    const secret = "unit-test-secret-0123456789abcdef";
    const first = hashSensitiveValue("12345678901", secret);
    const second = hashSensitiveValue("12345678901", secret);
    const otherSecret = hashSensitiveValue(
      "12345678901",
      "another-secret-0123456789abcdef",
    );
    const otherValue = hashSensitiveValue("12345678902", secret);

    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(first).toBe(second);
    expect(first).not.toBe(otherSecret);
    expect(first).not.toBe(otherValue);
    expect(first).not.toContain("12345678901");

    const hashes = hashServiceInputs(
      [
        { name: "nin", sensitive: true },
        { name: "network", sensitive: false },
      ],
      { nin: "12345678901", network: "MTN" },
      secret,
    );
    expect(Object.keys(hashes)).toEqual(["nin"]);
  });
});

describe("log redaction", () => {
  it("redacts sensitive keys and NIN/BVN/phone patterns in strings and objects", () => {
    expect(redactString("NIN 12345678901 BVN 98765432109")).toBe(
      "NIN 12*******01 BVN 98*******09",
    );
    expect(redactString("Call +2348012345678 now")).not.toContain(
      "+2348012345678",
    );

    const output = [];
    const logger = createLogger({
      level: "debug",
      sink: (line) => output.push(line),
    });
    const circular = { name: "loop" };
    circular.self = circular;

    logger.info("Request for 12345678901", {
      nin: "12345678901",
      bvn: "98765432109",
      phone: "08012345678",
      password: "Password123!",
      nested: {
        authorization: "Bearer secret-token",
        refreshToken: "refresh-secret",
        items: [{ phone: "08012345678" }],
      },
      error: new Error("failed for 98765432109"),
      circular,
    });

    const line = output.join("");
    expect(line).not.toContain("12345678901");
    expect(line).not.toContain("98765432109");
    expect(line).not.toContain("08012345678");
    expect(line).not.toContain("Password123!");
    expect(line).not.toContain("secret-token");
    expect(line).not.toContain("refresh-secret");
    expect(line).toContain("12*******01");
    expect(line).toContain("[REDACTED]");
    expect(line).toContain("[Circular]");

    const redacted = redactForLog({
      nin: "12345678901",
      note: "phone 08012345678",
      ok: 42,
    });
    expect(redacted.nin).toBe("[REDACTED]");
    expect(redacted.note).not.toContain("08012345678");
    expect(redacted.ok).toBe(42);
  });
});

describe("server provider adapters", () => {
  it("implements the full interface on mock and unconfigured adapters", () => {
    const mock = getProviderAdapter({ mode: "mock" });
    const unconfigured = getProviderAdapter({ mode: "unconfigured" });
    PROVIDER_METHODS.forEach((method) => {
      expect(typeof mock[method]).toBe("function");
      expect(typeof unconfigured[method]).toBe("function");
    });
    expect(() => createProviderAdapter({})).toThrow(/missing method/i);
  });

  it("mock adapter returns clearly fake masked results", async () => {
    const result = await executeProviderOperation(
      "identity.nin",
      { nin: "12345678901" },
      { mode: "mock" },
    );
    expect(result.mock).toBe(true);
    expect(result.message).toMatch(/mock|not real/i);
    expect(result.reference).toMatch(/^MOCK-NIN-/);
    expect(JSON.stringify(result)).not.toContain("12345678901");
    expect(JSON.stringify(result)).toContain("12*******01");

    const ninPhoneResult = await executeProviderOperation(
      "nimc.ninPhoneVerification",
      { nin: "12345678901", phone: "08012345678" },
      { mode: "mock" },
    );
    expect(ninPhoneResult.mock).toBe(true);
    expect(ninPhoneResult.reference).toMatch(/^MOCK-NIMC-NIN-PHONE-/);
    expect(JSON.stringify(ninPhoneResult)).not.toContain("12345678901");
    expect(JSON.stringify(ninPhoneResult)).not.toContain("08012345678");
    expect(JSON.stringify(ninPhoneResult)).toContain("12*******01");
    expect(JSON.stringify(ninPhoneResult)).toContain("08*******78");
  });

  it("unconfigured adapter fails clearly and provider config comes only from env", async () => {
    await expect(
      executeProviderOperation(
        "identity.bvn",
        { bvn: "12345678901" },
        { mode: "unconfigured" },
      ),
    ).rejects.toMatchObject({
      code: "PROVIDER_NOT_CONFIGURED",
      message: expect.stringMatching(/not configured/i),
    });

    const env = {};
    expect(getProviderEnvConfig(env)).toEqual({
      identity: { baseUrl: "", apiKey: "" },
      exams: { baseUrl: "", apiKey: "" },
      data: { baseUrl: "", apiKey: "" },
      nimc: { baseUrl: "", apiKey: "" },
    });

    const configured = getProviderEnvConfig({
      IDENTITY_PROVIDER_BASE_URL: "https://identity.provider.example",
      IDENTITY_PROVIDER_API_KEY: "placeholder-key",
    });
    expect(configured.identity.apiKey).toBe("placeholder-key");
    expect(mockAdapter.verifyNin).toBeTypeOf("function");
    expect(Object.keys(unconfiguredImplementations)).toEqual(PROVIDER_METHODS);
  });
});

describe("catalogue and environment", () => {
  it("keeps NIMC services gated per service by ENABLED_NIMC_SERVICES and keeps catalogue prices server-side", () => {
    const nin = getServiceById("nin-verification");
    expect(nin.price).toBe(1000);
    expect(isServiceEnabled(nin, [])).toBe(true);

    const nimc = getServiceById("nimc-nin-validation");
    expect(isNimcService(nimc)).toBe(true);
    expect(isServiceEnabled(nimc, [])).toBe(false);
    expect(isServiceEnabled(nimc, ["nimc-nin-validation"])).toBe(true);
    // Listing one NIMC service must not unlock another.
    expect(isServiceEnabled(nimc, ["nimc-nin-personalization"])).toBe(false);
    expect(getServiceById("does-not-exist")).toBeNull();

    const ninPhone = getServiceById("nimc-nin-phone-verification");
    expect(ninPhone).toMatchObject({
      name: "Verify NIN with Phone Number",
      category: "identity",
      subgroup: "NIN Verification",
      nimc: true,
      costPrice: 500,
      price: 500,
      providerKey: "nimc.ninPhoneVerification",
      fulfilment: "manual",
      manual: true,
    });
    expect(ninPhone.inputs.map((field) => field.name)).toEqual(["nin", "phone"]);
    expect(isNimcService(ninPhone)).toBe(true);
    expect(isServiceEnabled(ninPhone, [])).toBe(false);
    expect(isServiceEnabled(ninPhone, ["nimc-nin-validation"])).toBe(false);
    expect(isServiceEnabled(ninPhone, ["nimc-nin-phone-verification"])).toBe(true);
    for (const oldId of [
      "phone-verification",
      "phone-verification-v2",
      "phone-verification-v3",
    ]) {
      expect(getServiceById(oldId), oldId).toBeNull();
    }

    const personalization = getServiceById("nimc-nin-personalization");
    expect(personalization.bulk).toMatchObject({
      enabled: true,
      maxIdsPerSubmission: 100,
      slipFee: 0,
    });
    expect(personalization.bulk.trackingIdPattern).toBeTypeOf("string");
    expect(() => new RegExp(personalization.bulk.trackingIdPattern)).not.toThrow();
  });

  it("validates required secrets without echoing raw env values", () => {
    expect(() =>
      loadConfig({ ...baseTestEnv, JWT_ACCESS_SECRET: "short-secret" }),
    ).toThrow(/JWT_ACCESS_SECRET/);
    try {
      loadConfig({ ...baseTestEnv, IDENTIFIER_HASH_SECRET: "tiny-secret" });
    } catch (error) {
      expect(error.message).not.toContain("tiny-secret");
    }

    expect(() =>
      loadConfig({
        ...baseTestEnv,
        NODE_ENV: "production",
        FIELD_ENCRYPTION_KEY: undefined,
      }),
    ).toThrow(/FIELD_ENCRYPTION_KEY/);
    expect(() =>
      loadConfig({ ...baseTestEnv, FIELD_ENCRYPTION_KEY: "too-short" }),
    ).toThrow(/FIELD_ENCRYPTION_KEY/);

    const config = loadConfig({
      ...baseTestEnv,
      ENABLED_NIMC_SERVICES:
        " nimc-nin-validation, nimc-nin-personalization ,nimc-nin-validation ",
    });
    expect(config.enabledNimcServices).toEqual([
      "nimc-nin-validation",
      "nimc-nin-personalization",
    ]);
    expect(loadConfig(baseTestEnv).enabledNimcServices).toEqual([]);
  });

  it("configures trusted proxies and upload directory for deployment", () => {
    const development = loadConfig(baseTestEnv);
    expect(development.trustProxy).toBe(false);
    expect(development.uploadDir).toBeUndefined();

    const production = loadConfig({
      ...baseTestEnv,
      NODE_ENV: "production",
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "re_test_mock_key_never_real",
      EMAIL_FROM: "DosaClick <no-reply@example.test>",
      APP_URL: "https://app.example.test",
    });
    expect(production.trustProxy).toBe(1);

    expect(loadConfig({ ...baseTestEnv, TRUST_PROXY: "0" }).trustProxy).toBe(false);
    expect(loadConfig({ ...baseTestEnv, TRUST_PROXY: "2" }).trustProxy).toBe(2);
    expect(loadConfig({ ...baseTestEnv, TRUST_PROXY: "loopback" }).trustProxy).toBe(
      "loopback",
    );
    expect(
      loadConfig({ ...baseTestEnv, UPLOAD_DIR: " /data/uploads " }).uploadDir,
    ).toBe("/data/uploads");
    expect(
      loadConfig({
        ...baseTestEnv,
        CORS_ORIGINS: " https://app.example.test/ , https://admin.example.test ",
      }).corsOrigins,
    ).toEqual(["https://app.example.test", "https://admin.example.test"]);
  });

  it("keeps .env.example free of real provider credentials", () => {
    const envExample = fs.readFileSync(
      new URL("../.env.example", import.meta.url),
      "utf8",
    );
    expect(envExample).toContain("ENABLED_NIMC_SERVICES=");
    expect(envExample).not.toContain("ENABLE_NIMC_SERVICES");
    expect(envExample).not.toMatch(/^[A-Z_]*PROVIDER_API_KEY=/m);
    expect(envExample).not.toMatch(/^[A-Z_]*PROVIDER_BASE_URL=/m);
    expect(envExample).toMatch(
      /^# IDENTITY_PROVIDER_BASE_URL=https:\/\/identity\.provider\.example/m,
    );
  });
});
