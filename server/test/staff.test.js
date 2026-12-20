import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { ObjectId } from "mongodb";

import {
  buildApp,
  createTestContext,
  createAndLogin,
  fundWalletDirect,
} from "./helpers.js";
import { createDownloadSignature } from "../src/utils/downloadSignature.js";
import { refundFailedRequest } from "../src/services/serviceRequests.js";

const uploadsDir = fileURLToPath(new URL("../uploads/", import.meta.url));

const parseBuffer = (response, callback) => {
  const chunks = [];
  response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
  response.on("end", () => callback(null, Buffer.concat(chunks)));
};

describe("staff manual fulfilment", () => {
  let ctx;

  beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    ctx = await createTestContext({
      env: { ENABLE_NIMC_SERVICES: "true" },
    });
  }, 120000);

  afterAll(async () => {
    await ctx.cleanup();
    vi.restoreAllMocks();
  }, 60000);

  it("tracks manual requests through completion, download, and one refund", async () => {
    const staff = await createAndLogin(ctx, ctx.request, {
      email: `staffflow_${Date.now()}@example.com`,
      role: "staff",
    });
    const customer = await createAndLogin(ctx, ctx.request);
    await fundWalletDirect(ctx, customer.user.id, 15000);

    const serviceId = "nimc-nin-personalization";
    const submitRequest = async (idempotencyKey, nin) =>
      ctx.request
        .post(`/api/services/${serviceId}`)
        .set(customer.authHeader)
        .set("Idempotency-Key", idempotencyKey)
        .send({
          inputs: {
            nin,
            firstName: "Test",
            lastName: "Customer",
            dateOfBirth: "1990-01-01",
          },
        });
    const historyUrl = `/api/services/${serviceId}/requests`;

    const firstSubmission = await submitRequest(
      `staff-flow-complete-${Date.now()}`,
      "12345678901",
    );
    expect(firstSubmission.status).toBe(200);
    expect(firstSubmission.body.status).toBe("pending");
    const completedRequestId = firstSubmission.body.requestId;

    const pendingHistory = await ctx.request
      .get(historyUrl)
      .set(customer.authHeader);
    expect(pendingHistory.status).toBe(200);
    expect(pendingHistory.body.requests).toEqual(
      expect.arrayContaining([expect.objectContaining({ status: "pending" })]),
    );

    const claimed = await ctx.request
      .post(`/api/staff/queue/${completedRequestId}/claim`)
      .set(staff.authHeader)
      .send({});
    expect(claimed.status).toBe(200);
    expect(claimed.body.request.status).toBe("processing");
    const claimedNotifications = await ctx.db
      .collection("notifications")
      .find({
        userId: new ObjectId(customer.user.id),
        requestId: new ObjectId(completedRequestId),
        type: "claimed",
      })
      .toArray();
    expect(claimedNotifications).toHaveLength(1);
    expect(claimedNotifications[0].body).toContain("12*******01");
    expect(claimedNotifications[0].body).not.toContain("12345678901");

    const filename = `${randomUUID()}.pdf`;
    const filePath = path.join(uploadsDir, filename);
    const fileContents = Buffer.from("manual service result file");
    await fs.writeFile(filePath, fileContents);

    try {
      const completed = await ctx.request
        .post(`/api/staff/queue/${completedRequestId}/complete`)
        .set(staff.authHeader)
        .send({
          result: {
            title: "Personalization complete",
            message: "Your request is complete.",
          },
          fileReference: `/api/downloads/${filename}`,
        });
      expect(completed.status).toBe(200);
      expect(completed.body.request.status).toBe("completed");
      expect(completed.body.request.fileReference).toBe(
        `/api/downloads/${filename}`,
      );
      const completedNotifications = await ctx.db
        .collection("notifications")
        .find({
          userId: new ObjectId(customer.user.id),
          requestId: new ObjectId(completedRequestId),
          type: "completed",
        })
        .toArray();
      expect(completedNotifications).toHaveLength(1);

      const completedHistory = await ctx.request
        .get(historyUrl)
        .set(customer.authHeader);
      expect(completedHistory.status).toBe(200);
      expect(completedHistory.body.requests).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            status: "completed",
            hasResult: true,
            message: "Your request is complete.",
          }),
        ]),
      );

      const expiry = String(Date.now() + 60_000);
      const signature = createDownloadSignature({
        filename,
        userId: customer.user.id,
        expiry,
        secret: ctx.config.jwt.accessSecret,
      });
      const download = await ctx.request
        .get(
          `/api/staff/downloads/${filename}?sig=${signature}&exp=${expiry}`,
        )
        .set(customer.authHeader)
        .buffer(true)
        .parse(parseBuffer);
      expect(download.status).toBe(200);
      expect(download.body).toEqual(fileContents);
    } finally {
      await fs.rm(filePath, { force: true });
    }

    const secondSubmission = await submitRequest(
      `staff-flow-reject-${Date.now()}`,
      "10987654321",
    );
    expect(secondSubmission.status).toBe(200);
    expect(secondSubmission.body.status).toBe("pending");
    const rejectedRequestId = secondSubmission.body.requestId;

    const secondClaim = await ctx.request
      .post(`/api/staff/queue/${rejectedRequestId}/claim`)
      .set(staff.authHeader)
      .send({});
    expect(secondClaim.status).toBe(200);

    const reason = "Documents incomplete";
    const rejected = await ctx.request
      .post(`/api/staff/queue/${rejectedRequestId}/reject`)
      .set(staff.authHeader)
      .send({ reason });
    expect(rejected.status).toBe(200);
    expect(rejected.body.request.status).toBe("rejected");
    const rejectedNotifications = await ctx.db
      .collection("notifications")
      .find({
        userId: new ObjectId(customer.user.id),
        requestId: new ObjectId(rejectedRequestId),
        type: "rejected",
      })
      .toArray();
    expect(rejectedNotifications).toHaveLength(1);
    expect(rejectedNotifications[0].body).not.toContain("10987654321");

    const failedHistory = await ctx.request
      .get(`${historyUrl}?status=failed`)
      .set(customer.authHeader);
    expect(failedHistory.status).toBe(200);
    expect(failedHistory.body.requests).toEqual([
      expect.objectContaining({
        status: "rejected",
        message: reason,
        refundReference: rejected.body.refundReference,
      }),
    ]);

    const refundCount = await ctx.db.collection("transactions").countDocuments({
      serviceRequestId: new ObjectId(rejectedRequestId),
      type: "credit",
      reason: "refund",
    });
    expect(refundCount).toBe(1);
    const refundRequest = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(rejectedRequestId) });
    await refundFailedRequest({
      db: ctx.db,
      client: ctx.client,
      logger: ctx.logger,
      requestId: new ObjectId(rejectedRequestId),
      userId: refundRequest.userId,
      userRole: "user",
      service: {
        id: refundRequest.serviceId,
        name: refundRequest.serviceName,
      },
      amount: refundRequest.amount,
      currency: refundRequest.currency,
    });
    const refundNotifications = await ctx.db
      .collection("notifications")
      .find({
        userId: new ObjectId(customer.user.id),
        requestId: new ObjectId(rejectedRequestId),
        type: "refunded",
      })
      .toArray();
    expect(refundNotifications).toHaveLength(1);
    expect(refundNotifications[0].body).not.toContain("10987654321");
    const wallet = await ctx.request.get("/api/wallet").set(customer.authHeader);
    expect(wallet.body.balance).toBe(10000);
  });

  it("staff can claim a pending manual service request atomically", async () => {
    const staff = await createAndLogin(ctx, ctx.request, {
      email: `staffclaim_${Date.now()}@example.com`,
      role: "staff",
      name: "Staff Claim",
    });

    const customer = await createAndLogin(ctx, ctx.request, {
      email: `customerclaim_${Date.now()}@example.com`,
      role: "user",
      name: "Customer Claim",
    });
    await fundWalletDirect(ctx, customer.user.id, 10000);

    // Create a manual service request via NIN personalization (manual: true)
    const idempotencyKey = `manual-claim-${Date.now()}`;
    const customerRequested = await ctx.request
      .post("/api/services/nimc-nin-personalization")
      .set(customer.authHeader)
      .send({ inputs: { nin: "12345678901", firstName: "John", lastName: "Doe", dateOfBirth: "1990-01-01" } })
      .set("Idempotency-Key", idempotencyKey);
    expect(customerRequested.status).toBe(200);
    expect(customerRequested.body.status).toBe("pending");

    const requestId = customerRequested.body.requestId;

    // Staff claims the request
    const claimed = await ctx.request
      .post(`/api/staff/queue/${requestId}/claim`)
      .set(staff.authHeader)
      .send({});
    const loggedError = ctx.logs
      .map((line) => JSON.parse(line))
      .filter((entry) => entry.level === "error")
      .map((entry) => entry.meta?.error?.message)
      .filter(Boolean)
      .at(-1);
    expect(
      claimed.status,
      `claim error: ${claimed.body.error?.code}; ${loggedError || ""}`,
    ).toBe(200);
    expect(claimed.body.request.claimedBy).toBe(staff.user.id);

    const decrypted = await ctx.request
      .get(`/api/staff/queue/${requestId}/inputs`)
      .set(staff.authHeader);
    expect(decrypted.status).toBe(200);
    expect(decrypted.body.inputs.nin).toBe("12345678901");
    const decryptionAudits = await ctx.db
      .collection("audit_logs")
      .find({
        action: "service.input_decrypted",
        resourceId: new ObjectId(requestId),
      })
      .toArray();
    expect(decryptionAudits).toHaveLength(1);
    expect(decryptionAudits[0].actorId.toString()).toBe(staff.user.id);

    // Another staff cannot claim it
    const staff2 = await createAndLogin(ctx, ctx.request, {
      email: `staffclaim2_${Date.now()}@example.com`,
      role: "staff",
      name: "Staff Claim 2",
    });
    const doubleClaim = await ctx.request
      .post(`/api/staff/queue/${requestId}/claim`)
      .set(staff2.authHeader)
      .send({});
    expect(doubleClaim.status).toBe(409);
    expect(doubleClaim.body.error.code).toBe("REQUEST_ALREADY_CLAIMED");
    const deniedDecryption = await ctx.request
      .get(`/api/staff/queue/${requestId}/inputs`)
      .set(staff2.authHeader);
    expect(deniedDecryption.status).toBe(403);

    // Staff completes the request
    const completed = await ctx.request
      .post(`/api/staff/queue/${requestId}/complete`)
      .set(staff.authHeader)
      .send({ result: { title: "NIN Personalized", message: "Done", details: { status: "success" } } });
    expect(completed.status).toBe(200);
    expect(completed.body.request.status).toBe("completed");

    // Staff cannot re-claim a completed request
    const reClaim = await ctx.request
      .post(`/api/staff/queue/${requestId}/claim`)
      .set(staff2.authHeader)
      .send({});
    expect(reClaim.status).toBe(409);
  });

  it("staff can reject a claimed request with auto refund", async () => {
    const staff = await createAndLogin(ctx, ctx.request, {
      email: `staffreject_${Date.now()}@example.com`,
      role: "staff",
      name: "Staff Reject",
    });

    const customer = await createAndLogin(ctx, ctx.request, {
      email: `customerreject_${Date.now()}@example.com`,
      role: "user",
      name: "Customer Reject",
    });
    await fundWalletDirect(ctx, customer.user.id, 10000);

    const idempotencyKey = `manual-reject-${Date.now()}`;
    const requested = await ctx.request
      .post("/api/services/nimc-nin-personalization")
      .set(customer.authHeader)
      .send({ inputs: { nin: "12345678901", firstName: "Jane", lastName: "Doe", dateOfBirth: "1991-02-02" } })
      .set("Idempotency-Key", idempotencyKey);
    expect(requested.status).toBe(200);
    const requestId = requested.body.requestId;

    // Claim then reject
    const claimed = await ctx.request
      .post(`/api/staff/queue/${requestId}/claim`)
      .set(staff.authHeader)
      .send({});
    expect(claimed.status).toBe(200);

    const rejected = await ctx.request
      .post(`/api/staff/queue/${requestId}/reject`)
      .set(staff.authHeader)
      .send({ reason: "Documents incomplete" });
    expect(rejected.status).toBe(200);
    expect(rejected.body.request.status).toBe("rejected");
    expect(rejected.body.refundReference).toBeTruthy();

    // Customer's wallet should be refunded
    const wallet = await ctx.request
      .get("/api/wallet")
      .set(customer.authHeader);
    expect(wallet.status).toBe(200);
    expect(wallet.body.balance).toBe(10000);
  });

  it("admin can reassign a claimed request", async () => {
    const admin = await createAndLogin(ctx, ctx.request, {
      email: `adminreassign_${Date.now()}@example.com`,
      role: "admin",
      name: "Admin Reassign",
    });

    const staff1 = await createAndLogin(ctx, ctx.request, {
      email: `staffreassign1_${Date.now()}@example.com`,
      role: "staff",
      name: "Staff Reassign 1",
    });
    const staff2 = await createAndLogin(ctx, ctx.request, {
      email: `staffreassign2_${Date.now()}@example.com`,
      role: "staff",
      name: "Staff Reassign 2",
    });

    const customer = await createAndLogin(ctx, ctx.request, {
      email: `customerreassign_${Date.now()}@example.com`,
      role: "user",
      name: "Customer Reassign",
    });
    await fundWalletDirect(ctx, customer.user.id, 10000);

    const idempotencyKey = `manual-reassign-${Date.now()}`;
    const requested = await ctx.request
      .post("/api/services/nimc-nin-personalization")
      .set(customer.authHeader)
      .send({ inputs: { nin: "12345678901", firstName: "Bob", lastName: "Smith", dateOfBirth: "1992-03-03" } })
      .set("Idempotency-Key", idempotencyKey);
    expect(requested.status).toBe(200);
    const requestId = requested.body.requestId;

    // Staff1 claims
    const claimed = await ctx.request
      .post(`/api/staff/queue/${requestId}/claim`)
      .set(staff1.authHeader)
      .send({});
    expect(claimed.status).toBe(200);

    // Admin reassigns to staff2
    const reassigned = await ctx.request
      .post(`/api/staff/queue/${requestId}/reassign`)
      .set(admin.authHeader)
      .send({ staffId: staff2.user.id });
    expect(reassigned.status).toBe(200);
    expect(reassigned.body.request.claimedBy).toBe(staff2.user.id);

    // Staff1 can no longer complete it (not their claim)
    const completeByStaff1 = await ctx.request
      .post(`/api/staff/queue/${requestId}/complete`)
      .set(staff1.authHeader)
      .send({ result: { title: "Nope" } });
    expect(completeByStaff1.status).toBe(409);
  });

  it("non-staff cannot access staff routes", async () => {
    const user = await createAndLogin(ctx, ctx.request, {
      email: `nonstaff_${Date.now()}@example.com`,
      role: "user",
    });

    const denied = await ctx.request
      .get("/api/staff/queue")
      .set(user.authHeader);
    expect(denied.status).toBe(403);
  });

  it("rejects path traversal in download filenames", async () => {
    const user = await createAndLogin(ctx, ctx.request, {
      email: `downloadtraversal_${Date.now()}@example.com`,
    });

    const traversal = encodeURIComponent("../../package.json");
    const response = await ctx.request
      .get(`/api/staff/downloads/${traversal}?sig=invalid&exp=${Date.now() + 60_000}`)
      .set(user.authHeader);

    expect([400, 404]).toContain(response.status);
  });

  it("enforces download signature expiry and owner/admin access", async () => {
    const owner = await createAndLogin(ctx, ctx.request, {
      email: `downloadowner_${Date.now()}@example.com`,
    });
    const otherUser = await createAndLogin(ctx, ctx.request, {
      email: `downloadother_${Date.now()}@example.com`,
    });
    const admin = await createAndLogin(ctx, ctx.request, {
      email: `downloadadmin_${Date.now()}@example.com`,
      role: "admin",
    });

    const filename = `${randomUUID()}.pdf`;
    const filePath = path.join(uploadsDir, filename);
    const requestId = new ObjectId();
    const expiry = String(Date.now() + 60_000);
    const makeUrl = (userId, expiration = expiry) => {
      const signature = createDownloadSignature({
        filename,
        userId,
        expiry: expiration,
        secret: ctx.config.jwt.accessSecret,
      });
      return `/api/staff/downloads/${filename}?sig=${signature}&exp=${expiration}`;
    };

    await fs.writeFile(filePath, "test download content");
    await ctx.db.collection("service_requests").insertOne({
      _id: requestId,
      userId: new ObjectId(owner.user.id),
      fileReference: `/api/downloads/${filename}`,
    });

    try {
      const ownerDownload = await ctx.request
        .get(makeUrl(owner.user.id))
        .set(owner.authHeader);
      expect(ownerDownload.status).toBe(200);

      const otherUserDownload = await ctx.request
        .get(makeUrl(otherUser.user.id))
        .set(otherUser.authHeader);
      expect(otherUserDownload.status).toBe(403);

      const adminDownload = await ctx.request
        .get(makeUrl(admin.user.id))
        .set(admin.authHeader);
      expect(adminDownload.status).toBe(200);

      const expiredDownload = await ctx.request
        .get(makeUrl(owner.user.id, String(Date.now() - 1)))
        .set(owner.authHeader);
      expect(expiredDownload.status).toBe(400);
      expect(expiredDownload.body.error.code).toBe("EXPIRED_SIGNATURE");
    } finally {
      await ctx.db.collection("service_requests").deleteOne({ _id: requestId });
      await fs.rm(filePath, { force: true });
    }
  });
});
