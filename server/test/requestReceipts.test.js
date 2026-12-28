import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { ObjectId } from "mongodb";

import { createAndLogin, createTestContext } from "./helpers.js";

const parsePdf = (response, callback) => {
  const chunks = [];
  response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
  response.on("end", () => callback(null, Buffer.concat(chunks)));
};

describe("service request receipt endpoint", () => {
  let ctx;

  beforeAll(async () => {
    ctx = await createTestContext();
  }, 120000);

  afterAll(async () => {
    await ctx.cleanup();
  }, 60000);

  it("returns a masked receipt to the owner and admins only", async () => {
    const owner = await createAndLogin(ctx, ctx.request);
    const anotherUser = await createAndLogin(ctx, ctx.request);
    const admin = await createAndLogin(ctx, ctx.request, { role: "admin" });
    const requestId = new ObjectId();
    const createdAt = new Date("2026-03-01T10:00:00.000Z");
    const updatedAt = new Date("2026-03-01T10:15:00.000Z");

    await ctx.db.collection("service_requests").insertOne({
      _id: requestId,
      userId: owner.user._id,
      serviceId: "nimc-nin-phone-verification",
      serviceName: "Verify NIN with Phone Number",
      status: "rejected",
      reference: "SRV-RECEIPT-001",
      providerReference: "MANUAL-RECEIPT-001",
      amount: 500,
      currency: "NGN",
      maskedInputs: {
        nin: { encrypted: false, masked: "12*******01" },
        phone: { encrypted: false, masked: "08*******78" },
      },
      inputs: { nin: "12345678901", phone: "08012345678" },
      createdAt,
      updatedAt,
      rejectionReason: "Unable to verify the submitted details.",
    });

    const endpoint = `/api/requests/${requestId.toHexString()}/receipt`;
    const ownerResponse = await ctx.request
      .get(endpoint)
      .set(owner.authHeader)
      .buffer(true)
      .parse(parsePdf);

    expect(ownerResponse.status).toBe(200);
    expect(ownerResponse.headers["content-type"]).toMatch(/application\/pdf/);
    expect(ownerResponse.headers["content-disposition"]).toContain(".pdf");
    const pdf = ownerResponse.body.toString("ascii");
    expect(pdf).toContain("%PDF-1.4");
    expect(pdf).toContain("Reference: SRV-RECEIPT-001");
    expect(pdf).toContain("Service: Verify NIN with Phone Number");
    expect(pdf).toContain("Status: rejected");
    expect(pdf).toContain("Amount: 500 NGN");
    expect(pdf).toContain("Created: 2026-03-01T10:00:00.000Z");
    expect(pdf).toContain("Updated: 2026-03-01T10:15:00.000Z");
    expect(pdf).toContain("nin: 12*******01");
    expect(pdf).toContain("phone: 08*******78");
    expect(pdf).toContain(
      "Failure reason: Unable to verify the submitted details.",
    );
    expect(pdf).not.toContain("12345678901");
    expect(pdf).not.toContain("08012345678");

    const denied = await ctx.request.get(endpoint).set(anotherUser.authHeader);
    expect([403, 404]).toContain(denied.status);
    expect(denied.headers["content-type"]).not.toMatch(/application\/pdf/);

    const adminResponse = await ctx.request
      .get(endpoint)
      .set(admin.authHeader)
      .buffer(true)
      .parse(parsePdf);
    expect(adminResponse.status).toBe(200);
    expect(adminResponse.headers["content-type"]).toMatch(/application\/pdf/);
  });
});
