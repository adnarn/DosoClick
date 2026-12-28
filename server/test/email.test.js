import crypto from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { loadConfig } from "../src/config/env.js";
import { createEmailAdapter } from "../src/email/adapter.js";
import { sendEmailSafely } from "../src/email/send.js";
import {
  buildPasswordResetEmail,
  buildRequestCompletedEmail,
  buildRequestFailedEmail,
  buildVerificationEmail,
} from "../src/email/templates.js";
import {
  baseTestEnv,
  buildApp,
  createAndLogin,
  createTestContext,
  fundWalletDirect,
} from "./helpers.js";

const RESEND_TEST_ENV = {
  EMAIL_PROVIDER: "resend",
  RESEND_API_KEY: "re_test_mock_key_never_real",
  EMAIL_FROM: "DosaClick <no-reply@example.test>",
  APP_URL: "https://app.example.test",
};

const hashToken = (token) =>
  crypto.createHash("sha256").update(String(token)).digest("hex");

const okResponse = (id = "email_test_id") => ({
  ok: true,
  status: 200,
  json: async () => ({ id }),
});

const makeFetchMock = () => {
  const calls = [];
  const state = { fail: false };
  const fetchMock = vi.fn(async (url, options = {}) => {
    const body = JSON.parse(options.body);
    calls.push({ url, options, body });
    if (state.fail) throw new Error("Simulated Resend outage.");
    return okResponse(`email_${calls.length}`);
  });
  return { calls, state, fetchMock };
};

const tokenFromEmail = (body, path) => {
  const pattern = new RegExp(
    `https://app\\.example\\.test${path.replace(/\//g, "\\/")}\\?token=([a-f0-9]{64})`,
  );
  const match = `${body.html}\n${body.text}`.match(pattern);
  if (!match) throw new Error("Expected token link was not present in email.");
  return match[1];
};

describe("email configuration and adapter", () => {
  it("defaults to console and requires Resend values only when selected or in production", () => {
    const defaults = loadConfig(baseTestEnv);
    expect(defaults.email.provider).toBe("console");
    expect(defaults.emailProvider).toBe("console");

    expect(() =>
      loadConfig({ ...baseTestEnv, EMAIL_PROVIDER: "resend" }),
    ).toThrow(/RESEND_API_KEY/);
    expect(() =>
      loadConfig({
        ...baseTestEnv,
        EMAIL_PROVIDER: "resend",
        RESEND_API_KEY: "re_test_mock_key_never_real",
        EMAIL_FROM: "DosaClick <no-reply@example.test>",
      }),
    ).toThrow(/APP_URL/);

    expect(() =>
      loadConfig({
        ...baseTestEnv,
        NODE_ENV: "production",
        EMAIL_PROVIDER: "console",
        EMAIL_FROM: "DosaClick <no-reply@example.test>",
        APP_URL: "https://app.example.test",
      }),
    ).toThrow(/EMAIL_PROVIDER/);

    expect(() =>
      loadConfig({
        ...baseTestEnv,
        NODE_ENV: "production",
        EMAIL_PROVIDER: "resend",
        EMAIL_FROM: "DosaClick <no-reply@example.test>",
        APP_URL: "https://app.example.test",
      }),
    ).toThrow(/RESEND_API_KEY/);

    const resend = loadConfig({
      ...baseTestEnv,
      ...RESEND_TEST_ENV,
    });
    expect(resend.email).toMatchObject({
      provider: "resend",
      apiKey: RESEND_TEST_ENV.RESEND_API_KEY,
      from: RESEND_TEST_ENV.EMAIL_FROM,
      appUrl: RESEND_TEST_ENV.APP_URL,
    });
  });

  it("sends through the mocked Resend API with expected auth and payload", async () => {
    const fetchImpl = vi.fn(async () => okResponse("resend_msg_1"));
    const adapter = createEmailAdapter({
      provider: "resend",
      apiKey: RESEND_TEST_ENV.RESEND_API_KEY,
      from: RESEND_TEST_ENV.EMAIL_FROM,
      fetchImpl,
    });

    const result = await adapter.sendEmail({
      to: "customer@example.test",
      subject: "Hello",
      html: "<p>Hello</p>",
      text: "Hello",
    });

    expect(result).toEqual({
      id: "resend_msg_1",
      accepted: [{ address: "customer@example.test" }],
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(options.method).toBe("POST");
    expect(options.headers.Authorization).toBe(
      `Bearer ${RESEND_TEST_ENV.RESEND_API_KEY}`,
    );
    expect(options.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(options.body)).toEqual({
      from: RESEND_TEST_ENV.EMAIL_FROM,
      to: "customer@example.test",
      subject: "Hello",
      html: "<p>Hello</p>",
      text: "Hello",
    });
  });

  it("throws a safe error when the Resend API rejects a request", async () => {
    const adapter = createEmailAdapter({
      provider: "resend",
      apiKey: RESEND_TEST_ENV.RESEND_API_KEY,
      from: RESEND_TEST_ENV.EMAIL_FROM,
      fetchImpl: vi.fn(async () => ({
        ok: false,
        status: 422,
        json: async () => ({
          name: "validation_error",
          message: "Invalid from address",
        }),
      })),
    });

    await expect(
      adapter.sendEmail({
        to: "customer@example.test",
        subject: "Hello",
        text: "Hello",
      }),
    ).rejects.toMatchObject({
      name: "ResendRequestError",
      status: 422,
      providerCode: "validation_error",
      providerMessage: "Invalid from address",
    });
  });

  it("logs safe Resend error metadata without logging email bodies or tokens", async () => {
    const logger = { error: vi.fn() };
    const adapter = {
      sendEmail: vi.fn(async () => {
        const error = new Error("Resend email request failed with status 403.");
        error.name = "ResendRequestError";
        error.status = 403;
        error.providerCode = "validation_error";
        error.providerMessage =
          "The gmail.com domain is not verified. Please add and verify your domain.";
        throw error;
      }),
    };
    const token = "abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890";

    const result = await sendEmailSafely({
      emailAdapter: adapter,
      logger,
      type: "email_verification",
      to: "customer@example.test",
      message: {
        subject: "Verify your email",
        text: `https://app.example.test/auth/verify-email?token=${token}`,
      },
    });

    expect(result).toBe(false);
    expect(logger.error).toHaveBeenCalledWith(
      "Email delivery failed",
      expect.objectContaining({
        type: "email_verification",
        status: 403,
        providerCode: "validation_error",
        providerMessage:
          "The gmail.com domain is not verified. Please add and verify your domain.",
      }),
    );
    const logged = JSON.stringify(logger.error.mock.calls);
    expect(logged).not.toContain(token);
    expect(logged).not.toContain("verify-email");
  });

  it("escapes user text and omits sensitive request data from branded templates", () => {
    const malicious = `<script>alert("x")</script> & 'quoted'`;
    const verification = buildVerificationEmail({
      name: malicious,
      token: "abc123",
      appUrl: RESEND_TEST_ENV.APP_URL,
    });
    expect(verification.html).toContain("DosaClick");
    expect(verification.html).not.toContain("<script>");
    expect(verification.html).toContain(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;quoted&#39;",
    );
    expect(verification.text).toContain("https://app.example.test/auth/verify-email?token=abc123");

    const reset = buildPasswordResetEmail({
      name: malicious,
      token: "reset123",
      appUrl: RESEND_TEST_ENV.APP_URL,
    });
    expect(reset.html).not.toContain("<script>");
    expect(reset.text).toContain("https://app.example.test/auth/reset-password?token=reset123");

    const completed = buildRequestCompletedEmail({
      name: malicious,
      serviceName: `<b>Service</b>`,
      reference: "SRV-123",
      appUrl: RESEND_TEST_ENV.APP_URL,
    });
    expect(completed.html).not.toContain("<script>");
    expect(completed.html).not.toContain("<b>Service</b>");
    expect(completed.html).toContain("&lt;b&gt;Service&lt;/b&gt;");
    expect(completed.text).not.toContain("PIN");
    expect(completed.text).not.toContain("NIN");
    expect(completed.text).not.toContain("BVN");

    const failed = buildRequestFailedEmail({
      name: malicious,
      serviceName: "BVN Verification",
      reference: "SRV-456",
      reason: `<img src=x onerror=alert(1)> NIN 12345678901`,
      refundReference: "REFUND-456",
      appUrl: RESEND_TEST_ENV.APP_URL,
    });
    expect(failed.html).not.toContain("<img");
    expect(failed.html).not.toContain("12345678901");
    expect(failed.html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(failed.text).not.toContain("12345678901");
    expect(failed.text).not.toContain("password");
    expect(failed.text).not.toContain("PIN:");
  });
});

describe("email flows with mocked Resend", () => {
  let ctx;

  beforeAll(async () => {
    ctx = await createTestContext();
  }, 120000);

  afterAll(async () => {
    await ctx.cleanup();
  }, 60000);

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const buildResendApp = (extraEnv = {}) =>
    buildApp(ctx, { env: { ...RESEND_TEST_ENV, ...extraEnv } });

  it("registers without sending a real email, stores only a hashed token, and verifies once", async () => {
    const { calls, fetchMock } = makeFetchMock();
    vi.stubGlobal("fetch", fetchMock);
    const built = buildResendApp();
    const email = `verify_flow_${Date.now()}@example.test`;
    const password = "Password123!";

    const registered = await built.request.post("/api/auth/register").send({
      email,
      password,
      name: "Verify Flow",
    });
    expect(registered.status).toBe(201);
    expect(registered.body.verificationToken).toBeUndefined();
    expect(registered.body.token).toBeUndefined();

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect(calls[0].options.headers.Authorization).toBe(
      `Bearer ${RESEND_TEST_ENV.RESEND_API_KEY}`,
    );
    expect(calls[0].body).toMatchObject({
      from: RESEND_TEST_ENV.EMAIL_FROM,
      to: email,
    });
    expect(calls[0].body.html).toContain("DosaClick");
    expect(calls[0].body.text).toContain("DosaClick");
    expect(calls[0].body.html).not.toContain(password);
    expect(calls[0].body.text).not.toContain(password);

    const verificationToken = tokenFromEmail(
      calls[0].body,
      "/auth/verify-email",
    );
    expect(JSON.stringify(registered.body)).not.toContain(verificationToken);
    const tokenRecord = await ctx.db
      .collection("email_verification_tokens")
      .findOne({ email, source: "registration" });
    expect(tokenRecord.tokenHash).toBe(hashToken(verificationToken));
    expect(tokenRecord.tokenHash).not.toBe(verificationToken);
    expect(tokenRecord.usedAt).toBeNull();
    expect(tokenRecord.expiresAt.getTime()).toBeGreaterThan(Date.now());

    const verified = await built.request
      .post("/api/auth/verify-email")
      .send({ token: verificationToken });
    expect(verified.status).toBe(200);

    const storedUser = await ctx.db
      .collection("users")
      .findOne({ emailNormalized: email });
    expect(storedUser.emailVerified).toBe(true);

    const reused = await built.request
      .post("/api/auth/verify-email")
      .send({ token: verificationToken });
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe("INVALID_TOKEN");
  });

  it("rejects expired verification tokens", async () => {
    const { calls, fetchMock } = makeFetchMock();
    vi.stubGlobal("fetch", fetchMock);
    const built = buildResendApp();
    const email = `expired_verify_${Date.now()}@example.test`;

    const registered = await built.request.post("/api/auth/register").send({
      email,
      password: "Password123!",
      name: "Expired Verify",
    });
    expect(registered.status).toBe(201);
    const token = tokenFromEmail(calls[0].body, "/auth/verify-email");
    await ctx.db.collection("email_verification_tokens").updateOne(
      { email, source: "registration" },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );

    const expired = await built.request
      .post("/api/auth/verify-email")
      .send({ token });
    expect(expired.status).toBe(401);
  });

  it("keeps registration and logs safe when Resend fails", async () => {
    const { calls, state, fetchMock } = makeFetchMock();
    state.fail = true;
    vi.stubGlobal("fetch", fetchMock);
    const built = buildResendApp();
    const email = `register_failure_${Date.now()}@example.test`;
    ctx.logs.length = 0;

    const registered = await built.request.post("/api/auth/register").send({
      email,
      password: "Password123!",
      name: "Resilient Registration",
    });
    expect(registered.status).toBe(201);
    expect(registered.body.user.email).toBe(email);
    const user = await ctx.db
      .collection("users")
      .findOne({ emailNormalized: email });
    expect(user).toBeTruthy();

    const token = tokenFromEmail(calls[0].body, "/auth/verify-email");
    const logs = ctx.logs.join("\n");
    expect(logs).toContain("Email delivery failed");
    expect(logs).not.toContain(token);
    expect(logs).not.toContain("verify-email");
  });

  it("limits verification resends to one per minute and five per hour", async () => {
    const { calls, fetchMock } = makeFetchMock();
    vi.stubGlobal("fetch", fetchMock);
    const built = buildResendApp();
    const email = `resend_limits_${Date.now()}@example.test`;

    const registered = await built.request.post("/api/auth/register").send({
      email,
      password: "Password123!",
      name: "Resend Limits",
    });
    expect(registered.status).toBe(201);
    const authHeader = {
      Authorization: `Bearer ${registered.body.accessToken}`,
    };

    const first = await built.request
      .post("/api/auth/resend-verification")
      .set(authHeader);
    expect(first.status).toBe(200);
    expect(calls).toHaveLength(2);

    const immediate = await built.request
      .post("/api/auth/resend-verification")
      .set(authHeader);
    expect(immediate.status).toBe(429);
    expect(immediate.body.error.code).toBe("EMAIL_RESEND_RATE_LIMITED");
    expect(calls).toHaveLength(2);

    const user = await ctx.db
      .collection("users")
      .findOne({ emailNormalized: email });
    const backdateResends = () =>
      ctx.db.collection("email_verification_tokens").updateMany(
        { userId: user._id, source: "resend" },
        { $set: { createdAt: new Date(Date.now() - 2 * 60 * 1000) } },
      );

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await backdateResends();
      const allowed = await built.request
        .post("/api/auth/resend-verification")
        .set(authHeader);
      expect(allowed.status).toBe(200);
    }
    expect(calls).toHaveLength(6);
    expect(
      await ctx.db
        .collection("email_verification_tokens")
        .countDocuments({ userId: user._id, source: "resend" }),
    ).toBe(5);

    await backdateResends();
    const hourlyLimit = await built.request
      .post("/api/auth/resend-verification")
      .set(authHeader);
    expect(hourlyLimit.status).toBe(429);
    expect(hourlyLimit.body.error.code).toBe("EMAIL_RESEND_RATE_LIMITED");
    expect(calls).toHaveLength(6);
  });

  it("returns the same forgot-password response for missing and failing existing users without logging tokens", async () => {
    const { calls, state, fetchMock } = makeFetchMock();
    vi.stubGlobal("fetch", fetchMock);
    const built = buildResendApp();

    const missing = await built.request
      .post("/api/auth/forgot-password")
      .send({ email: `missing_${Date.now()}@example.test` });
    expect(missing.status).toBe(200);
    expect(calls).toHaveLength(0);

    const email = `forgot_failure_${Date.now()}@example.test`;
    const registered = await built.request.post("/api/auth/register").send({
      email,
      password: "Password123!",
      name: "Forgot Failure",
    });
    expect(registered.status).toBe(201);
    state.fail = true;
    ctx.logs.length = 0;

    const existing = await built.request
      .post("/api/auth/forgot-password")
      .send({ email });
    expect(existing.status).toBe(200);
    expect(existing.body).toEqual(missing.body);

    expect(calls.length).toBeGreaterThanOrEqual(2);
    const resetEmail = calls[calls.length - 1].body;
    const token = tokenFromEmail(resetEmail, "/auth/reset-password");
    const logs = ctx.logs.join("\n");
    expect(logs).toContain("Email delivery failed");
    expect(logs).not.toContain(token);
    expect(logs).not.toContain("reset-password");

    const record = await ctx.db
      .collection("password_reset_tokens")
      .findOne({ email });
    expect(record.tokenHash).toBe(hashToken(token));
    expect(record.tokenHash).not.toBe(token);
  });

  it("resets a password once with a hashed expiring token", async () => {
    const { calls, state, fetchMock } = makeFetchMock();
    vi.stubGlobal("fetch", fetchMock);
    const built = buildResendApp();
    const email = `reset_flow_${Date.now()}@example.test`;
    const oldPassword = "Password123!";
    const newPassword = "NewPassword456!";

    await built.request.post("/api/auth/register").send({
      email,
      password: oldPassword,
      name: "Reset Flow",
    });
    const forgot = await built.request
      .post("/api/auth/forgot-password")
      .send({ email });
    expect(forgot.status).toBe(200);
    const resetToken = tokenFromEmail(
      calls[calls.length - 1].body,
      "/auth/reset-password",
    );

    const reset = await built.request.post("/api/auth/reset-password").send({
      token: resetToken,
      password: newPassword,
    });
    expect(reset.status).toBe(200);

    const reused = await built.request.post("/api/auth/reset-password").send({
      token: resetToken,
      password: "AnotherPassword789!",
    });
    expect(reused.status).toBe(401);

    const oldLogin = await built.request
      .post("/api/auth/login")
      .send({ email, password: oldPassword });
    expect(oldLogin.status).toBe(401);
    const newLogin = await built.request
      .post("/api/auth/login")
      .send({ email, password: newPassword });
    expect(newLogin.status).toBe(200);

    state.fail = false;
    await built.request.post("/api/auth/forgot-password").send({ email });
    const expiredToken = tokenFromEmail(
      calls[calls.length - 1].body,
      "/auth/reset-password",
    );
    await ctx.db.collection("password_reset_tokens").updateMany(
      { email, usedAt: null },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );
    const expired = await built.request.post("/api/auth/reset-password").send({
      token: expiredToken,
      password: "ExpiredPassword789!",
    });
    expect(expired.status).toBe(401);
  });

  it("blocks unverified users from spending or creating a reserved account", async () => {
    const { fetchMock } = makeFetchMock();
    vi.stubGlobal("fetch", fetchMock);
    const built = buildResendApp();
    const user = await createAndLogin(ctx, built.request, {
      email: `unverified_spend_${Date.now()}@example.test`,
    });
    await fundWalletDirect(ctx, user.user._id, 5000);

    const blockedSpend = await built.request
      .post("/api/services/nin-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", `unverified-${Date.now()}`)
      .send({ inputs: { nin: "12345678901" } });
    expect(blockedSpend.status).toBe(403);
    expect(blockedSpend.body.error.code).toBe("EMAIL_VERIFICATION_REQUIRED");

    const blockedAccount = await built.request
      .post("/api/wallet/account")
      .set(user.authHeader)
      .send({ bvn: "12345678901", consent: true });
    expect(blockedAccount.status).toBe(403);
    expect(blockedAccount.body.error.code).toBe("EMAIL_VERIFICATION_REQUIRED");

    const walletAfter = await ctx.db
      .collection("wallets")
      .findOne({ userId: user.user._id });
    expect(walletAfter.balanceKobo).toBe(500000);
    expect(
      await ctx.db
        .collection("transactions")
        .countDocuments({ userId: user.user._id, type: "debit" }),
    ).toBe(0);

    await ctx.db
      .collection("users")
      .updateOne({ _id: user.user._id }, { $set: { emailVerified: true } });
    const allowed = await built.request
      .post("/api/services/nin-verification")
      .set(user.authHeader)
      .set("Idempotency-Key", `verified-${Date.now()}`)
      .send({ inputs: { nin: "12345678901" } });
    expect(allowed.status).toBe(200);
  });

  it("sends branded request emails with no sensitive fields and does not undo updates when email fails", async () => {
    const { calls, state, fetchMock } = makeFetchMock();
    vi.stubGlobal("fetch", fetchMock);
    const built = buildResendApp({
      ENABLED_NIMC_SERVICES: "nimc-nin-personalization",
      APP_URL: RESEND_TEST_ENV.APP_URL,
    });
    const staff = await createAndLogin(ctx, built.request, {
      role: "staff",
      email: `email_staff_${Date.now()}@example.test`,
    });
    const customer = await createAndLogin(ctx, built.request, {
      email: `email_customer_${Date.now()}@example.test`,
      name: "Email Customer",
    });
    await ctx.db
      .collection("users")
      .updateOne({ _id: customer.user._id }, { $set: { emailVerified: true } });
    await fundWalletDirect(ctx, customer.user._id, 15000);
    const rawNin = "12345678901";

    const submit = async (key) =>
      built.request
        .post("/api/services/nimc-nin-personalization")
        .set(customer.authHeader)
        .set("Idempotency-Key", key)
        .send({
          inputs: {
            nin: rawNin,
            firstName: "Email",
            lastName: "Customer",
            dateOfBirth: "1990-01-01",
          },
        });

    const first = await submit(`email-complete-${Date.now()}`);
    expect(first.status).toBe(200);
    await built.request
      .post(`/api/staff/queue/${first.body.requestId}/claim`)
      .set(staff.authHeader)
      .send({});
    const completed = await built.request
      .post(`/api/staff/queue/${first.body.requestId}/complete`)
      .set(staff.authHeader)
      .send({
        result: {
          title: "Personalization complete",
          message: "Your request is complete.",
        },
      });
    expect(completed.status).toBe(200);
    expect(completed.body.request.status).toBe("completed");

    const completedEmail = calls[calls.length - 1].body;
    expect(completedEmail.to).toBe(customer.email);
    expect(completedEmail.subject).toMatch(/complete/i);
    expect(completedEmail.html).toContain("DosaClick");
    expect(completedEmail.html).toContain(first.body.reference);
    expect(`${completedEmail.html}\n${completedEmail.text}`).not.toContain(
      rawNin,
    );
    expect(`${completedEmail.html}\n${completedEmail.text}`).not.toContain(
      "12*******01",
    );

    const second = await submit(`email-reject-${Date.now()}`);
    expect(second.status).toBe(200);
    await built.request
      .post(`/api/staff/queue/${second.body.requestId}/claim`)
      .set(staff.authHeader)
      .send({});
    state.fail = true;
    ctx.logs.length = 0;
    const reason = `<img src=x onerror=alert(1)> NIN 10987654321`;
    const rejected = await built.request
      .post(`/api/staff/queue/${second.body.requestId}/reject`)
      .set(staff.authHeader)
      .send({ reason });
    expect(rejected.status).toBe(200);
    expect(rejected.body.request.status).toBe("rejected");
    expect(rejected.body.refundReference).toMatch(/^REFUND-/);

    const failedEmail = calls[calls.length - 1].body;
    expect(failedEmail.subject).toMatch(/could not be completed|failed/i);
    expect(failedEmail.html).not.toContain("<img");
    expect(failedEmail.html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(`${failedEmail.html}\n${failedEmail.text}`).not.toContain(
      rawNin,
    );
    expect(`${failedEmail.html}\n${failedEmail.text}`).not.toContain(
      "10987654321",
    );
    expect(ctx.logs.join("\n")).toContain("Email delivery failed");
    expect(ctx.logs.join("\n")).not.toContain("10987654321");
  });
});
