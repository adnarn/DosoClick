import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { ObjectId } from "mongodb";

import { createAndLogin, createTestContext } from "./helpers.js";

describe("staff queue filters and stats", () => {
  let ctx;

  beforeAll(async () => {
    ctx = await createTestContext();
  }, 120000);

  afterAll(async () => {
    await ctx.cleanup();
  }, 60000);

  it("filters and paginates results, scopes staff, counts statuses, and masks inputs", async () => {
    const staff = await createAndLogin(ctx, ctx.request, { role: "staff" });
    const otherStaff = await createAndLogin(ctx, ctx.request, { role: "staff" });
    const admin = await createAndLogin(ctx, ctx.request, { role: "admin" });
    const customer = await createAndLogin(ctx, ctx.request);
    const now = Date.now();
    const rawInput = "raw-queue-input-sentinel";
    const records = [
      {
        status: "pending",
        serviceId: "service-alpha",
        providerReference: "ALPHA-PENDING",
        createdAt: new Date(now - 30 * 60 * 60 * 1000),
      },
      {
        status: "processing",
        serviceId: "service-alpha",
        providerReference: "ALPHA-OWN-PROC-OLD",
        claimedBy: staff.user.id,
        createdAt: new Date(now - 40 * 60 * 60 * 1000),
        inputs: { nin: rawInput },
        sensitiveHashes: { nin: "hash-must-not-be-returned" },
        maskedInputs: {
          nin: {
            encrypted: true,
            masked: "12*******01",
            iv: "dGVzdGl2",
            data: "ZW5jcnlwdGVk",
            authTag: "dGVzdHRhZw==",
          },
        },
      },
      {
        status: "processing",
        serviceId: "service-alpha",
        providerReference: "ALPHA-OWN-PROC-NEW",
        claimedBy: staff.user.id,
        createdAt: new Date(now - 2 * 60 * 60 * 1000),
      },
      {
        status: "processing",
        serviceId: "service-alpha",
        providerReference: "ALPHA-OTHER-PROC",
        claimedBy: otherStaff.user.id,
        createdAt: new Date(now - 50 * 60 * 60 * 1000),
      },
      {
        status: "completed",
        serviceId: "service-beta",
        providerReference: "BETA-OWN-COMPLETED",
        claimedBy: staff.user.id,
        createdAt: new Date(now - 5 * 60 * 60 * 1000),
      },
      {
        status: "rejected",
        serviceId: "service-beta",
        providerReference: "BETA-OTHER-REJECTED",
        claimedBy: otherStaff.user.id,
        createdAt: new Date(now - 1 * 60 * 60 * 1000),
      },
    ].map((record) => ({
      _id: new ObjectId(),
      userId: customer.user._id,
      idempotencyKey: `queue-test-${new ObjectId().toHexString()}`,
      serviceName: record.serviceId,
      amount: 1000,
      currency: "NGN",
      maskedInputs: {},
      ...record,
      updatedAt: record.createdAt,
    }));

    await ctx.db.collection("service_requests").insertMany(records);

    const staffQueue = await ctx.request
      .get("/api/staff/queue?page=1&limit=100")
      .set(staff.authHeader);
    expect(staffQueue.status).toBe(200);
    expect(staffQueue.body.requests.map((request) => request.reference).sort()).toEqual(
      [
        "ALPHA-PENDING",
        "ALPHA-OWN-PROC-OLD",
        "ALPHA-OWN-PROC-NEW",
        "BETA-OWN-COMPLETED",
      ].sort(),
    );
    expect(
      staffQueue.body.requests.find(
        (request) => request.reference === "ALPHA-PENDING",
      ).pendingTooLong,
    ).toBe(true);
    expect(JSON.stringify(staffQueue.body)).not.toContain(rawInput);
    expect(staffQueue.body.requests[0]).not.toHaveProperty("inputs");
    expect(staffQueue.body.requests[0]).not.toHaveProperty("sensitiveHashes");

    const filtered = await ctx.request
      .get(
        "/api/staff/queue?service=service-alpha&status=processing&minAgeHours=24&search=OWN-PROC&page=1&limit=1",
      )
      .set(staff.authHeader);
    expect(filtered.status).toBe(200);
    expect(filtered.body.pagination).toMatchObject({
      page: 1,
      limit: 1,
      total: 1,
      totalPages: 1,
    });
    expect(filtered.body.requests[0]).toMatchObject({
      reference: "ALPHA-OWN-PROC-OLD",
      status: "processing",
      pendingTooLong: false,
      maskedInputs: { nin: "12*******01" },
    });
    expect(JSON.stringify(filtered.body)).not.toContain(rawInput);

    const firstPage = await ctx.request
      .get("/api/staff/queue?service=service-alpha&status=processing&page=1&limit=1")
      .set(staff.authHeader);
    const secondPage = await ctx.request
      .get("/api/staff/queue?service=service-alpha&status=processing&page=2&limit=1")
      .set(staff.authHeader);
    expect(firstPage.body.pagination.total).toBe(2);
    expect(secondPage.body.pagination).toMatchObject({
      page: 2,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
    expect(firstPage.body.requests[0].id).not.toBe(secondPage.body.requests[0].id);

    const staffStats = await ctx.request
      .get("/api/staff/queue/stats")
      .set(staff.authHeader);
    expect(staffStats.body.stats).toEqual({
      pending: 1,
      processing: 2,
      completed: 1,
      rejected: 0,
      pendingTooLong: 1,
    });

    const adminStats = await ctx.request
      .get("/api/staff/queue/stats")
      .set(admin.authHeader);
    expect(adminStats.body.stats).toEqual({
      pending: 1,
      processing: 3,
      completed: 1,
      rejected: 1,
      pendingTooLong: 1,
    });
    const adminQueue = await ctx.request
      .get("/api/staff/queue?page=1&limit=100")
      .set(admin.authHeader);
    expect(adminQueue.body.pagination.total).toBe(records.length);
  });
});
