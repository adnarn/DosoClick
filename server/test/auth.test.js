import { describe, it, expect, beforeAll, afterAll } from "vitest";

import {
  buildApp,
  createAndLogin,
  createTestContext,
  registerUser,
} from "./helpers.js";

let ctx;

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.cleanup();
}, 60000);

const refreshCookieFrom = (response) =>
  response.headers["set-cookie"]
    ?.find((cookie) => cookie.startsWith("refreshToken="))
    ?.split(";")[0];

const csrfHeaders = {
  Origin: "http://localhost",
  "X-Requested-With": "XMLHttpRequest",
};

describe("auth", () => {
  it("allows credentialed refresh preflights from the local Vite origin", async () => {
    const built = buildApp(ctx, {
      env: { NODE_ENV: "development", CORS_ORIGINS: "" },
    });
    const response = await built.request
      .options("/api/auth/refresh")
      .set("Origin", "http://127.0.0.1:3001")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type,x-requested-with");

    expect(response.status).toBe(204);
    expect(response.headers["access-control-allow-origin"]).toBe(
      "http://127.0.0.1:3001",
    );
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
    expect(response.headers["access-control-allow-headers"]).toContain(
      "X-Requested-With",
    );
  });

  it("registers a user with a hashed password and default role user", async () => {
    const { response, body, email, password } = await registerUser(
      ctx.request,
      { email: "register@example.com", name: "Register User", password: "Password123!" },
    );

    expect(response.status).toBe(201);
    expect(body.success).toBe(true);
    expect(body.user).toMatchObject({
      email,
      name: "Register User",
      role: "user",
    });
    expect(body.user).not.toHaveProperty("passwordHash");
    expect(body.accessToken).toBeTruthy();
    expect(body).not.toHaveProperty("refreshToken");
    expect(refreshCookieFrom(response)).toMatch(/^refreshToken=/);

    const stored = await ctx.db
      .collection("users")
      .findOne({ emailNormalized: email });
    expect(stored.passwordHash).toBeTruthy();
    expect(stored.passwordHash).not.toBe(password);
    expect(stored.passwordHash.startsWith("$2")).toBe(true);

    const wallet = await ctx.db.collection("wallets").findOne({
      userId: stored._id,
    });
    expect(wallet.balanceKobo).toBe(0);
  });

  it("rejects role escalation on public registration and duplicate emails", async () => {
    const escalate = await ctx.request.post("/api/auth/register").send({
      email: "escalate@example.com",
      password: "Password123!",
      name: "Escalator",
      role: "admin",
    });
    expect(escalate.status).toBe(201);
    expect(escalate.body.user.role).toBe("user");

    const duplicate = await ctx.request.post("/api/auth/register").send({
      email: "register@example.com",
      password: "Password123!",
      name: "Duplicate User",
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("EMAIL_TAKEN");

    const weak = await ctx.request.post("/api/auth/register").send({
      email: "weak@example.com",
      password: "short",
      name: "Weak Password",
    });
    expect(weak.status).toBe(400);
  });

  it("logs in, authenticates /me, rejects bad credentials and missing tokens", async () => {
    const login = await ctx.request.post("/api/auth/login").send({
      email: "register@example.com",
      password: "Password123!",
    });
    expect(login.status).toBe(200);
    expect(login.body.accessToken).toBeTruthy();
    expect(login.body.user.role).toBe("user");
    expect(JSON.stringify(login.body)).not.toContain("passwordHash");

    const me = await ctx.request
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${login.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("register@example.com");

    const bad = await ctx.request.post("/api/auth/login").send({
      email: "register@example.com",
      password: "WrongPassword!",
    });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe("INVALID_CREDENTIALS");

    const noToken = await ctx.request.get("/api/wallet");
    expect(noToken.status).toBe(401);
    expect(noToken.body.error.code).toBe("AUTH_REQUIRED");

    const badToken = await ctx.request
      .get("/api/auth/me")
      .set("Authorization", "Bearer not-a-real-token");
    expect(badToken.status).toBe(401);
  });

  it("rotates refresh tokens and rejects revoked reuse", async () => {
    const login = await ctx.request.post("/api/auth/login").send({
      email: "register@example.com",
      password: "Password123!",
    });
    const oldRefreshCookie = refreshCookieFrom(login);
    expect(oldRefreshCookie).toBeTruthy();

    const refreshed = await ctx.request
      .post("/api/auth/refresh")
      .set("Cookie", oldRefreshCookie)
      .set(csrfHeaders);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body).not.toHaveProperty("refreshToken");
    const rotatedRefreshCookie = refreshCookieFrom(refreshed);
    expect(rotatedRefreshCookie).toBeTruthy();
    expect(rotatedRefreshCookie).not.toBe(oldRefreshCookie);

    const reuse = await ctx.request
      .post("/api/auth/refresh")
      .set("Cookie", oldRefreshCookie)
      .set(csrfHeaders);
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe("INVALID_REFRESH_TOKEN");

    const me = await ctx.request
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${refreshed.body.accessToken}`);
    expect(me.status).toBe(200);

    const logout = await ctx.request
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${refreshed.body.accessToken}`)
      .set("Cookie", rotatedRefreshCookie)
      .set(csrfHeaders);
    expect(logout.status).toBe(200);

    const afterLogout = await ctx.request
      .post("/api/auth/refresh")
      .set("Cookie", rotatedRefreshCookie)
      .set(csrfHeaders);
    expect(afterLogout.status).toBe(401);
  });

  it("allows admins to create staff and blocks non-admin users from admin endpoints", async () => {
    const admin = await createAndLogin(ctx, ctx.request, {
      email: "admin@example.com",
      role: "admin",
    });
    const normal = await createAndLogin(ctx, ctx.request, {
      email: "normal@example.com",
      role: "user",
    });

    const denied = await ctx.request
      .post("/api/auth/users")
      .set(normal.authHeader)
      .send({
        email: "staff1@example.com",
        password: "Password123!",
        name: "Staff One",
        role: "staff",
      });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("FORBIDDEN");

    const created = await ctx.request
      .post("/api/auth/users")
      .set(admin.authHeader)
      .send({
        email: "staff1@example.com",
        password: "Password123!",
        name: "Staff One",
        role: "staff",
      });
    expect(created.status).toBe(201);
    expect(created.body.user.role).toBe("staff");

    const staffLogin = await ctx.request.post("/api/auth/login").send({
      email: "staff1@example.com",
      password: "Password123!",
    });
    expect(staffLogin.status).toBe(200);
    expect(staffLogin.body.user.role).toBe("staff");

    const audit = await ctx.request
      .get("/api/audit-logs?action=user.created")
      .set(admin.authHeader);
    expect(audit.status).toBe(200);
    expect(audit.body.logs.length).toBeGreaterThanOrEqual(1);
    expect(audit.body.logs[0].actorRole).toBe("admin");

    const auditDenied = await ctx.request
      .get("/api/audit-logs")
      .set(normal.authHeader);
    expect(auditDenied.status).toBe(403);
  });

  it("sets helmet headers and rate limits auth endpoints", async () => {
    const root = await ctx.request.get("/");
    expect(root.status).toBe(200);
    expect(root.body).toMatchObject({
      success: true,
      service: "DosaClick API",
      status: "ok",
    });

    const health = await ctx.request.get("/health");
    expect(health.status).toBe(200);
    expect(health.headers["x-content-type-options"]).toBe("nosniff");

    const limited = buildApp(ctx, { env: { AUTH_RATE_LIMIT_MAX: "2" } });
    const attempt = (index) =>
      limited.request.post("/api/auth/login").send({
        email: `missing-${index}@example.com`,
        password: "Password123!",
      });

    const first = await attempt(1);
    const second = await attempt(2);
    const third = await attempt(3);

    expect(first.status).toBe(401);
    expect(second.status).toBe(401);
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe("RATE_LIMITED");
  });
});
