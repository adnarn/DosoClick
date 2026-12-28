import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { ObjectId } from "mongodb";

import { createAndLogin, createTestContext } from "./helpers.js";

describe("notifications API", () => {
  let ctx;

  beforeAll(async () => {
    ctx = await createTestContext();
  }, 120000);

  afterAll(async () => {
    await ctx.cleanup();
  }, 60000);

  it("limits list, read, and unread counts to the authenticated owner", async () => {
    const owner = await createAndLogin(ctx, ctx.request);
    const otherUser = await createAndLogin(ctx, ctx.request);
    const requestId = new ObjectId();
    const ownerUnreadId = new ObjectId();
    const ownerReadId = new ObjectId();
    const ownerRemainingUnreadId = new ObjectId();
    const otherUnreadId = new ObjectId();
    const older = new Date("2026-01-01T00:00:00.000Z");
    const newer = new Date("2026-01-02T00:00:00.000Z");

    await ctx.db.collection("notifications").insertMany([
      {
        _id: ownerUnreadId,
        userId: new ObjectId(owner.user.id),
        type: "claimed",
        title: "Request claimed",
        body: "NIN Verification - nin: 12*******01",
        requestId,
        serviceId: "nin-verification",
        readAt: null,
        createdAt: newer,
      },
      {
        _id: ownerReadId,
        userId: new ObjectId(owner.user.id),
        type: "completed",
        title: "Request completed",
        body: "NIN Verification - nin: 12*******01",
        requestId,
        serviceId: "nin-verification",
        readAt: older,
        createdAt: older,
      },
      {
        _id: ownerRemainingUnreadId,
        userId: new ObjectId(owner.user.id),
        type: "completed",
        title: "Request completed",
        body: "NIN Verification - nin: 12*******01",
        requestId,
        serviceId: "nin-verification",
        readAt: null,
        createdAt: older,
      },
      {
        _id: otherUnreadId,
        userId: new ObjectId(otherUser.user.id),
        type: "rejected",
        title: "Request rejected",
        body: "WAEC Verification - examNumber: 12****89",
        requestId: new ObjectId(),
        serviceId: "waec-verification",
        readAt: null,
        createdAt: newer,
      },
    ]);

    const ownerList = await ctx.request
      .get("/api/notifications?page=1&limit=1")
      .set(owner.authHeader);
    expect(ownerList.status).toBe(200);
    expect(ownerList.body).toMatchObject({
      unreadCount: 2,
      pagination: { page: 1, limit: 1, total: 3, totalPages: 3 },
    });
    expect(ownerList.body.notifications).toHaveLength(1);
    expect(ownerList.body.notifications[0].id).toBe(ownerUnreadId.toHexString());
    expect(ownerList.body.notifications[0].body).not.toContain("12345678901");

    const otherList = await ctx.request
      .get("/api/notifications")
      .set(otherUser.authHeader);
    expect(otherList.status).toBe(200);
    expect(otherList.body.unreadCount).toBe(1);
    expect(otherList.body.notifications.map((item) => item.id)).toEqual([
      otherUnreadId.toHexString(),
    ]);

    const deniedRead = await ctx.request
      .post(`/api/notifications/${otherUnreadId.toHexString()}/read`)
      .set(owner.authHeader)
      .send({});
    expect(deniedRead.status).toBe(404);
    const deniedReadAll = await ctx.db
      .collection("notifications")
      .findOne({ _id: otherUnreadId });
    expect(deniedReadAll.readAt).toBeNull();

    const markedRead = await ctx.request
      .post(`/api/notifications/${ownerUnreadId.toHexString()}/read`)
      .set(owner.authHeader)
      .send({});
    expect(markedRead.status).toBe(200);
    expect(markedRead.body.notification.readAt).toBeTruthy();

    const markedAll = await ctx.request
      .post("/api/notifications/read-all")
      .set(owner.authHeader)
      .send({});
    expect(markedAll.status).toBe(200);
    expect(markedAll.body.modifiedCount).toBe(1);

    const ownerAfterRead = await ctx.request
      .get("/api/notifications")
      .set(owner.authHeader);
    expect(ownerAfterRead.body.unreadCount).toBe(0);
    const otherAfterRead = await ctx.db
      .collection("notifications")
      .findOne({ _id: otherUnreadId });
    expect(otherAfterRead.readAt).toBeNull();
  });

  it("creates the requested owner and read-state indexes", async () => {
    const indexes = await ctx.db.collection("notifications").indexes();
    expect(indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "notifications_user_created",
          key: { userId: 1, createdAt: -1 },
        }),
        expect.objectContaining({
          name: "notifications_user_read",
          key: { userId: 1, readAt: 1 },
        }),
      ]),
    );
  });
});
