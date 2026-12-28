import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  buildApp,
  createAndLogin,
  createTestContext,
  fundWalletDirect,
} from "./helpers.js";
import { refundFailedRequest } from "../src/services/serviceRequests.js";
import { hashSensitiveValue } from "../src/utils/hash.js";
import { toObjectId } from "../src/utils/ids.js";

const uploadsDir = fileURLToPath(new URL("../uploads/", import.meta.url));
const SERVICE_ID = "nimc-nin-personalization";
const UNIT_PRICE = 5000;
const ENABLED_ENV = { ENABLED_NIMC_SERVICES: SERVICE_ID };
const PDF_BYTES = Buffer.from(
  "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  "ascii",
);

const uniqueKey = (label) => `${label}-${Date.now()}-${randomUUID()}`;

const makeTrackingIds = (count, prefix = "TRK") =>
  Array.from(
    { length: count },
    (_, index) => `${prefix}${String(index + 1).padStart(6, "0")}`,
  );

const submitBulk = (request, authHeader, { ids, key, serviceId = SERVICE_ID }) =>
  request
    .post("/api/bulk-jobs")
    .set(authHeader)
    .set("Idempotency-Key", key)
    .send({ serviceId, trackingIds: ids });

const getWalletKobo = async (ctx, userId) =>
  (await ctx.db.collection("wallets").findOne({ userId })).balanceKobo;

const getBinary = (request, url, headers = {}) => {
  let pending = request.get(url).buffer(true);
  for (const [key, value] of Object.entries(headers)) {
    pending = pending.set(key, value);
  }
  return pending.parse((res, callback) => {
    const chunks = [];
    res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    res.on("end", () => callback(null, Buffer.concat(chunks)));
  });
};

describe("NIN Personalization bulk tracking-ID jobs", () => {
  let ctx;

  beforeAll(async () => {
    ctx = await createTestContext({ env: ENABLED_ENV });
  }, 120000);

  afterAll(async () => {
    await ctx.cleanup();
  }, 60000);

  it("submits one job and one debit per unique ID, stores IDs encrypted, and masks them in lists/search", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 20000);

    const [firstId, secondId, thirdId] = ["ABC12345", "DEF67890", "GHI24680"];
    const rawIds = [firstId, secondId, thirdId];
    const response = await submitBulk(ctx.request, user.authHeader, {
      ids: ` ${firstId}, ${firstId}\n${secondId}\t${thirdId}, ${firstId} `,
      key: uniqueKey("bulk-basic"),
    });

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
    expect(response.body.count).toBe(3);
    expect(response.body.unitPrice).toBe(UNIT_PRICE);
    expect(response.body.total).toBe(UNIT_PRICE * 3);
    expect(response.body.currency).toBe("NGN");
    expect(response.body.jobs).toHaveLength(3);
    expect(response.body.submissionId).toMatch(/^[a-f\d]{24}$/);

    const serialized = JSON.stringify(response.body);
    for (const rawId of rawIds) {
      expect(serialized).not.toContain(rawId);
    }
    for (const job of response.body.jobs) {
      expect(job.status).toBe("pending");
      expect(job.amount).toBe(UNIT_PRICE);
      expect(job.trackingIdMasked).toMatch(/\*/);
      expect(job.trackingIdMasked).not.toBe(firstId);
    }

    expect(await getWalletKobo(ctx, user.user._id)).toBe(20000 * 100 - 15000 * 100);
    const debits = await ctx.db
      .collection("transactions")
      .find({ userId: user.user._id, type: "debit", reason: "service_purchase" })
      .toArray();
    expect(debits).toHaveLength(3);
    expect(debits.every((debit) => debit.amountKobo === UNIT_PRICE * 100)).toBe(true);

    const storedJobs = await ctx.db
      .collection("service_requests")
      .find({ userId: user.user._id, requestType: "bulk_job" })
      .toArray();
    expect(storedJobs).toHaveLength(3);
    const storedText = JSON.stringify(storedJobs);
    for (const rawId of rawIds) {
      expect(storedText).not.toContain(rawId);
    }
    const expectedHashes = rawIds.map((rawId) =>
      hashSensitiveValue(rawId, ctx.config.identifierHashSecret),
    );
    for (const doc of storedJobs) {
      expect(doc.maskedInputs.trackingId.encrypted).toBe(true);
      expect(typeof doc.maskedInputs.trackingId.iv).toBe("string");
      expect(typeof doc.maskedInputs.trackingId.data).toBe("string");
      expect(typeof doc.maskedInputs.trackingId.authTag).toBe("string");
      expect(expectedHashes).toContain(doc.trackingIdHash);
    }
    const submission = await ctx.db
      .collection("bulk_submissions")
      .findOne({ _id: toObjectId(response.body.submissionId) });
    expect(submission.count).toBe(3);

    const list = await ctx.request
      .get("/api/bulk-jobs")
      .query({ serviceId: SERVICE_ID, page: 1, limit: 20 });
    const authorizedList = await ctx.request
      .get("/api/bulk-jobs")
      .set(user.authHeader)
      .query({ serviceId: SERVICE_ID, page: 1, limit: 20 });
    expect(list.status).toBe(401);
    expect(authorizedList.status).toBe(200);
    expect(authorizedList.body.jobs).toHaveLength(3);
    expect(authorizedList.body.stats).toMatchObject({
      total: 3,
      pending: 3,
      inProgress: 0,
      processing: 3,
      completed: 0,
      failed: 0,
    });
    expect(authorizedList.body.pagination).toMatchObject({
      page: 1,
      limit: 20,
      total: 3,
      totalPages: 1,
    });
    const listText = JSON.stringify(authorizedList.body);
    for (const rawId of rawIds) {
      expect(listText).not.toContain(rawId);
    }

    // Pagination + sorting
    const pageTwo = await ctx.request
      .get("/api/bulk-jobs")
      .set(user.authHeader)
      .query({ serviceId: SERVICE_ID, page: 2, limit: 2, sort: "createdAt", order: "asc" });
    expect(pageTwo.status).toBe(200);
    expect(pageTwo.body.jobs).toHaveLength(1);
    expect(pageTwo.body.pagination.totalPages).toBe(2);

    // Exact tracking-ID search uses the hash and never matches partial IDs.
    const exact = await ctx.request
      .get("/api/bulk-jobs")
      .set(user.authHeader)
      .query({ serviceId: SERVICE_ID, search: secondId });
    expect(exact.status).toBe(200);
    expect(exact.body.jobs).toHaveLength(1);
    expect(exact.body.jobs[0].id).toBe(response.body.jobs[1].id);
    expect(JSON.stringify(exact.body)).not.toContain(secondId);

    const partial = await ctx.request
      .get("/api/bulk-jobs")
      .set(user.authHeader)
      .query({ serviceId: SERVICE_ID, search: "DEF678" });
    expect(partial.status).toBe(200);
    expect(partial.body.jobs).toHaveLength(0);

    // Single tracking-ID check box (owner only)
    const checked = await ctx.request
      .post("/api/bulk-jobs/check-status")
      .set(user.authHeader)
      .send({ serviceId: SERVICE_ID, trackingId: thirdId });
    expect(checked.status).toBe(200);
    expect(checked.body.job.id).toBe(response.body.jobs[2].id);
    expect(JSON.stringify(checked.body)).not.toContain(thirdId);

    const unknown = await ctx.request
      .post("/api/bulk-jobs/check-status")
      .set(user.authHeader)
      .send({ serviceId: SERVICE_ID, trackingId: "ZZZ99999" });
    expect(unknown.status).toBe(404);
  });

  it("validates tracking-ID format and enforces the 100 IDs-per-submission limit", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 600000);

    const tooMany = await submitBulk(ctx.request, user.authHeader, {
      ids: makeTrackingIds(101).join("\n"),
      key: uniqueKey("bulk-too-many"),
    });
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error.code).toBe("VALIDATION_ERROR");
    expect(tooMany.body.error.details.fields.trackingIds).toMatch(/100/);

    const invalidFormat = await submitBulk(ctx.request, user.authHeader, {
      ids: "ABC-123, short, VALID12345, VALID12345",
      key: uniqueKey("bulk-invalid-format"),
    });
    expect(invalidFormat.status).toBe(422);
    expect(invalidFormat.body.error.details.invalidCount).toBe(2);

    const empty = await submitBulk(ctx.request, user.authHeader, {
      ids: " , \n\t ",
      key: uniqueKey("bulk-empty"),
    });
    expect(empty.status).toBe(422);

    expect(await getWalletKobo(ctx, user.user._id)).toBe(600000 * 100);
    expect(
      await ctx.db
        .collection("service_requests")
        .countDocuments({ userId: user.user._id, requestType: "bulk_job" }),
    ).toBe(0);

    // Exactly 100 unique IDs is allowed.
    const hundred = await submitBulk(ctx.request, user.authHeader, {
      ids: makeTrackingIds(100).join(","),
      key: uniqueKey("bulk-100"),
    });
    expect(hundred.status).toBe(201);
    expect(hundred.body.count).toBe(100);
    expect(hundred.body.total).toBe(UNIT_PRICE * 100);
    expect(await getWalletKobo(ctx, user.user._id)).toBe(100000 * 100);
  });

  it("is all-or-nothing when the wallet cannot cover every ID", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 12000);

    const key = uniqueKey("bulk-insufficient");
    const response = await submitBulk(ctx.request, user.authHeader, {
      ids: "LOWBAL001, LOWBAL002, LOWBAL003",
      key,
    });
    expect(response.status).toBe(402);
    expect(response.body.error.code).toBe("INSUFFICIENT_BALANCE");

    expect(await getWalletKobo(ctx, user.user._id)).toBe(12000 * 100);
    expect(
      await ctx.db.collection("service_requests").countDocuments({ userId: user.user._id }),
    ).toBe(0);
    expect(
      await ctx.db
        .collection("transactions")
        .countDocuments({ userId: user.user._id, type: "debit" }),
    ).toBe(0);
    expect(
      await ctx.db
        .collection("bulk_submissions")
        .countDocuments({ userId: user.user._id, idempotencyKey: key }),
    ).toBe(0);
    expect(
      await ctx.db.collection("audit_logs").countDocuments({
        actorId: user.user._id,
        action: { $in: ["bulk_jobs.submitted", "service.requested"] },
      }),
    ).toBe(0);
  });

  it("replays an idempotent submission without charging or creating jobs twice", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 20000);
    const key = uniqueKey("bulk-replay");
    const ids = "REPLAY001, REPLAY002";

    const first = await submitBulk(ctx.request, user.authHeader, { ids, key });
    expect(first.status).toBe(201);
    const second = await submitBulk(ctx.request, user.authHeader, { ids, key });
    expect(second.status).toBe(200);
    expect(second.body.idempotentReplay).toBe(true);
    expect(second.body.submissionId).toBe(first.body.submissionId);
    expect(second.body.jobs.map((job) => job.id)).toEqual(
      first.body.jobs.map((job) => job.id),
    );

    // Replaying with different pasted IDs must not create or charge anything new.
    const third = await submitBulk(ctx.request, user.authHeader, {
      ids: "OTHER0001, OTHER0002, OTHER0003",
      key,
    });
    expect(third.status).toBe(200);
    expect(third.body.idempotentReplay).toBe(true);
    expect(third.body.jobs).toHaveLength(2);

    expect(await getWalletKobo(ctx, user.user._id)).toBe(10000 * 100);
    expect(
      await ctx.db.collection("service_requests").countDocuments({ userId: user.user._id }),
    ).toBe(2);
    expect(
      await ctx.db
        .collection("transactions")
        .countDocuments({ userId: user.user._id, type: "debit" }),
    ).toBe(2);
  });

  it("blocks other users from listing, viewing, status-checking, and downloading someone else's job", async () => {
    const owner = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const intruder = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, owner.user._id, 10000);

    const submitted = await submitBulk(ctx.request, owner.authHeader, {
      ids: "PRIVATE001, PRIVATE002",
      key: uniqueKey("bulk-owner"),
    });
    expect(submitted.status).toBe(201);
    const jobId = submitted.body.jobs[0].id;

    const intruderList = await ctx.request
      .get("/api/bulk-jobs")
      .set(intruder.authHeader)
      .query({ serviceId: SERVICE_ID });
    expect(intruderList.status).toBe(200);
    expect(intruderList.body.jobs).toHaveLength(0);
    expect(intruderList.body.stats.total).toBe(0);

    const intruderDetail = await ctx.request
      .get(`/api/bulk-jobs/${jobId}`)
      .set(intruder.authHeader);
    expect(intruderDetail.status).toBe(403);

    const intruderCheck = await ctx.request
      .post("/api/bulk-jobs/check-status")
      .set(intruder.authHeader)
      .send({ serviceId: SERVICE_ID, trackingId: "PRIVATE001" });
    expect(intruderCheck.status).toBe(404);

    const intruderSlipAccess = await ctx.request
      .post(`/api/bulk-jobs/${jobId}/slip-access`)
      .set(intruder.authHeader);
    expect(intruderSlipAccess.status).toBe(403);

    const intruderSlip = await ctx.request
      .post(`/api/bulk-jobs/${jobId}/slip`)
      .set(intruder.authHeader);
    expect(intruderSlip.status).toBe(403);

    const ownerDetail = await ctx.request
      .get(`/api/bulk-jobs/${jobId}`)
      .set(owner.authHeader);
    expect(ownerDetail.status).toBe(200);
    expect(ownerDetail.body.job.id).toBe(jobId);
  });

  it("gates each NIMC service independently via ENABLED_NIMC_SERVICES and makes no debit when locked", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 20000);

    const locked = buildApp(ctx, { env: { ENABLED_NIMC_SERVICES: "" } });
    // Enabling a different NIMC service must not unlock NIN Personalization.
    const otherOnly = buildApp(ctx, {
      env: { ENABLED_NIMC_SERVICES: "nimc-nin-validation" },
    });

    for (const built of [locked, otherOnly]) {
      const denied = await submitBulk(built.request, user.authHeader, {
        ids: "LOCKED001, LOCKED002",
        key: uniqueKey("bulk-locked"),
      });
      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe("NIMC_LICENCE_REQUIRED");

      const list = await built.request.get("/api/services").set(user.authHeader);
      expect(list.status).toBe(200);
      const personalization = list.body.services.find(
        (entry) => entry.id === SERVICE_ID,
      );
      expect(personalization.enabled).toBe(false);
      expect(personalization.available).toBe(false);
      expect(personalization.disabledReason).toMatch(/NIMC licence/);
      expect(personalization.bulk).toMatchObject({
        enabled: true,
        maxIdsPerSubmission: 100,
        slipFee: 0,
      });
      expect(personalization.bulk.trackingIdPattern).toBeTypeOf("string");

      const ninValidation = list.body.services.find(
        (entry) => entry.id === "nimc-nin-validation",
      );
      expect(ninValidation.enabled).toBe(
        built.config.enabledNimcServices.includes("nimc-nin-validation"),
      );
    }

    expect(await getWalletKobo(ctx, user.user._id)).toBe(20000 * 100);
    expect(
      await ctx.db.collection("service_requests").countDocuments({ userId: user.user._id }),
    ).toBe(0);

    const enabled = buildApp(ctx, { env: ENABLED_ENV });
    const enabledList = await enabled.request.get("/api/services").set(user.authHeader);
    const unlocked = enabledList.body.services.find(
      (entry) => entry.id === SERVICE_ID,
    );
    expect(unlocked.enabled).toBe(true);
    expect(unlocked.available).toBe(true);
    expect(unlocked.disabledReason).toBeNull();
  });

  it("completes a bulk job with an official PDF slip, charges the slip fee once, and allows only the owner to download it", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const otherUser = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const staff = await createAndLogin(ctx, ctx.request, {
      role: "staff",
      emailVerified: true,
    });
    const admin = await createAndLogin(ctx, ctx.request, {
      role: "admin",
      emailVerified: true,
    });
    await fundWalletDirect(ctx, user.user._id, 16000);

    const rawIds = ["SLIP00001", "SLIP00002", "SLIP00003"];
    const submitted = await submitBulk(ctx.request, user.authHeader, {
      ids: rawIds.join("\n"),
      key: uniqueKey("bulk-slip"),
    });
    expect(submitted.status).toBe(201);
    // 16000 - 3 * 5000 = 1000 Naira left, enough for the job but not the slip fee below.
    expect(await getWalletKobo(ctx, user.user._id)).toBe(1000 * 100);
    const job = submitted.body.jobs[0];
    const jobId = job.id;

    const claimed = await ctx.request
      .post(`/api/staff/queue/${jobId}/claim`)
      .set(staff.authHeader)
      .send({});
    expect(claimed.status).toBe(200);
    expect(claimed.body.request.status).toBe("processing");
    expect(claimed.body.request.isBulkJob).toBe(true);
    expect(JSON.stringify(claimed.body)).not.toContain(rawIds[0]);

    const completeUrl = `/api/staff/queue/${jobId}/complete`;

    const withoutSlip = await ctx.request
      .post(completeUrl)
      .set(staff.authHeader)
      .send({ result: { title: "Does not need a slip" } });
    expect(withoutSlip.status).toBe(400);
    expect(withoutSlip.body.error.code).toBe("SLIP_REQUIRED");

    const pngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const wrongType = await ctx.request
      .post(completeUrl)
      .set(staff.authHeader)
      .attach("file", pngBuffer, {
        filename: "slip.png",
        contentType: "image/png",
      });
    expect(wrongType.status).toBe(400);
    expect(wrongType.body.error.code).toBe("INVALID_SLIP_TYPE");

    const fakePdf = await ctx.request
      .post(completeUrl)
      .set(staff.authHeader)
      .attach("file", Buffer.from("not really a pdf"), {
        filename: "slip.pdf",
        contentType: "application/pdf",
      });
    expect(fakePdf.status).toBe(400);
    expect(fakePdf.body.error.code).toBe("INVALID_UPLOAD_CONTENT");

    const rawName = "Ada Lovelace";
    const rawNin = "98765432101";
    let uploadedFilename = null;
    let storedJob = null;
    try {
      const completed = await ctx.request
        .post(completeUrl)
        .set(staff.authHeader)
        .field(
          "result",
          JSON.stringify({ title: "NIN Personalization completed", message: "Slip attached." }),
        )
        .field("name", rawName)
        .field("nin", rawNin)
        .attach("file", PDF_BYTES, {
          filename: "official-slip.pdf",
          contentType: "application/pdf",
        });
      expect(completed.status).toBe(200);
      expect(completed.body.request.status).toBe("completed");
      expect(completed.body.request.isBulkJob).toBe(true);
      expect(completed.body.request.hasSlip).toBe(true);
      expect(completed.body.request.slipAvailable).toBe(true);
      expect(completed.body.request.fileReference).toMatch(
        /^\/api\/downloads\/[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\.pdf$/i,
      );
      expect(completed.body.request.result.name).toBeTypeOf("string");
      expect(completed.body.request.result.nin).toBeTypeOf("string");
      expect(completed.body.request.result.name).toMatch(/\*/);
      expect(completed.body.request.result.nin).toMatch(/\*/);
      const completedText = JSON.stringify(completed.body);
      expect(completedText).not.toContain(rawName);
      expect(completedText).not.toContain(rawNin);
      expect(completedText).not.toContain(rawIds[0]);

      storedJob = await ctx.db
        .collection("service_requests")
        .findOne({ _id: toObjectId(jobId) });
      expect(storedJob.status).toBe("completed");
      expect(storedJob.result.name.encrypted).toBe(true);
      expect(storedJob.result.nin.encrypted).toBe(true);
      const storedResultText = JSON.stringify(storedJob.result);
      expect(storedResultText).not.toContain(rawName);
      expect(storedResultText).not.toContain(rawNin);

      uploadedFilename = path.basename(storedJob.fileReference);
      const uploadedBytes = await fs.readFile(path.join(uploadsDir, uploadedFilename));
      expect(uploadedBytes.equals(PDF_BYTES)).toBe(true);

      // Staff queue must expose only masked tracking IDs and masked result fields.
      const queue = await ctx.request
        .get("/api/staff/queue")
        .set(staff.authHeader)
        .query({ service: SERVICE_ID, status: "completed", limit: 100 });
      expect(queue.status).toBe(200);
      const queueItem = queue.body.requests.find((item) => item.id === jobId);
      expect(queueItem).toBeTruthy();
      expect(queueItem.isBulkJob).toBe(true);
      expect(queueItem.result.name).toBeTypeOf("string");
      expect(queueItem.result.name).toMatch(/\*/);
      const queueText = JSON.stringify(queue.body);
      for (const rawId of rawIds) {
        expect(queueText).not.toContain(rawId);
      }
      expect(queueText).not.toContain(rawName);
      expect(queueText).not.toContain(rawNin);

      // Admin sets the slip fee (default was 0).
      const adminListBefore = await ctx.request
        .get("/api/admin/bulk-jobs")
        .set(admin.authHeader)
        .query({ service: SERVICE_ID });
      expect(adminListBefore.status).toBe(200);
      const adminItem = adminListBefore.body.jobs.find((item) => item.id === jobId);
      expect(adminItem).toBeTruthy();
      expect(adminItem.isBulkJob).toBe(true);
      expect(adminItem.slipFee).toBe(0);
      const adminListText = JSON.stringify(adminListBefore.body);
      for (const rawId of rawIds) {
        expect(adminListText).not.toContain(rawId);
      }
      expect(adminListText).not.toContain(rawName);
      expect(adminListText).not.toContain(rawNin);

      const forbiddenFee = await ctx.request
        .post("/api/admin/bulk-jobs/slip-fee")
        .set(user.authHeader)
        .send({ serviceId: SERVICE_ID, slipFee: 2500 });
      expect(forbiddenFee.status).toBe(403);

      const feeResponse = await ctx.request
        .post("/api/admin/bulk-jobs/slip-fee")
        .set(admin.authHeader)
        .send({ serviceId: SERVICE_ID, slipFee: 2500 });
      expect(feeResponse.status).toBe(200);
      expect(feeResponse.body.slipFee).toBe(2500);

      const services = await ctx.request.get("/api/services").set(user.authHeader);
      const personalization = services.body.services.find(
        (entry) => entry.id === SERVICE_ID,
      );
      expect(personalization.bulk.slipFee).toBe(2500);

      // Owner cannot afford the slip fee yet: no charge, no charge marker.
      const insufficient = await ctx.request
        .post(`/api/bulk-jobs/${jobId}/slip-access`)
        .set(user.authHeader);
      expect(insufficient.status).toBe(402);
      expect(insufficient.body.error.code).toBe("INSUFFICIENT_BALANCE");
      expect(await getWalletKobo(ctx, user.user._id)).toBe(1000 * 100);
      const stillUncharged = await ctx.db
        .collection("service_requests")
        .findOne({ _id: storedJob._id });
      expect(stillUncharged.slipFeeChargedAt).toBeUndefined();
      expect(
        await ctx.db
          .collection("transactions")
          .countDocuments({ userId: user.user._id, reason: "slip_fee" }),
      ).toBe(0);

      await fundWalletDirect(ctx, user.user._id, 4000);
      expect(await getWalletKobo(ctx, user.user._id)).toBe(5000 * 100);

      const access = await ctx.request
        .post(`/api/bulk-jobs/${jobId}/slip-access`)
        .set(user.authHeader);
      expect(access.status).toBe(200);
      expect(access.body.fee).toBe(2500);
      expect(access.body.feeChargedNow).toBe(true);
      expect(access.body.alreadyCharged).toBe(false);
      expect(access.body.balance).toBe(2500);
      expect(access.body.downloadUrl).toMatch(
        new RegExp(`^/api/bulk-jobs/${jobId}/slip-file\\?exp=\\d+&sig=[a-f\\d]+$`),
      );
      expect(await getWalletKobo(ctx, user.user._id)).toBe(2500 * 100);

      // Fetching the signed slip URL returns the uploaded official PDF bytes.
      const downloaded = await getBinary(ctx.request, access.body.downloadUrl);
      expect(downloaded.status).toBe(200);
      expect(downloaded.headers["content-type"]).toMatch(/application\/pdf/);
      expect(Buffer.isBuffer(downloaded.body)).toBe(true);
      expect(downloaded.body.equals(PDF_BYTES)).toBe(true);

      const tampered = await ctx.request.get(
        access.body.downloadUrl.replace(/sig=[^&]+/, "sig=deadbeef"),
      );
      expect(tampered.status).toBe(400);
      expect(tampered.body.error.code).toBe("INVALID_SIGNATURE");

      const secondAccess = await ctx.request
        .post(`/api/bulk-jobs/${jobId}/slip-access`)
        .set(user.authHeader);
      expect(secondAccess.status).toBe(200);
      expect(secondAccess.body.feeChargedNow).toBe(false);
      expect(secondAccess.body.alreadyCharged).toBe(true);
      expect(await getWalletKobo(ctx, user.user._id)).toBe(2500 * 100);
      const slipDebits = await ctx.db
        .collection("transactions")
        .find({ userId: user.user._id, reason: "slip_fee" })
        .toArray();
      expect(slipDebits).toHaveLength(1);
      expect(slipDebits[0].amountKobo).toBe(2500 * 100);
      expect(slipDebits[0].idempotencyKey).toBe(`slip-fee:${jobId}`);

      // Direct owner download also never charges again.
      const direct = await getBinary(
        ctx.request,
        `/api/bulk-jobs/${jobId}/slip`,
      );
      expect(direct.status).toBe(401);
      const directAuthed = await getBinary(
        ctx.request,
        `/api/bulk-jobs/${jobId}/slip`,
        user.authHeader,
      );
      expect(directAuthed.status).toBe(200);
      expect(directAuthed.body.equals(PDF_BYTES)).toBe(true);
      expect(
        await ctx.db
          .collection("transactions")
          .countDocuments({ userId: user.user._id, reason: "slip_fee" }),
      ).toBe(1);

      // Another user can never download or access the slip.
      const otherAccess = await ctx.request
        .post(`/api/bulk-jobs/${jobId}/slip-access`)
        .set(otherUser.authHeader);
      expect(otherAccess.status).toBe(403);
      const otherDirect = await getBinary(
        ctx.request,
        `/api/bulk-jobs/${jobId}/slip`,
        otherUser.authHeader,
      );
      expect(otherDirect.status).toBe(403);
      expect(await getWalletKobo(ctx, otherUser.user._id)).toBe(0);

      // Admin copying the tracking ID is audited, and the audit log never stores it.
      const copied = await ctx.request
        .post(`/api/admin/bulk-jobs/${jobId}/copy-tracking-id`)
        .set(admin.authHeader);
      expect(copied.status).toBe(200);
      expect(copied.body.trackingId).toBe(rawIds[0]);
      const copyAudits = await ctx.db
        .collection("audit_logs")
        .find({ action: "admin.bulk_job.tracking_id_copied" })
        .toArray();
      expect(copyAudits).toHaveLength(1);
      expect(JSON.stringify(copyAudits)).not.toContain(rawIds[0]);
      expect(copyAudits[0].resourceType).toBe("bulk_job");

      const userCopy = await ctx.request
        .post(`/api/admin/bulk-jobs/${jobId}/copy-tracking-id`)
        .set(user.authHeader);
      expect(userCopy.status).toBe(403);
    } finally {
      // Reset the globally stored slip fee and remove the uploaded slip fixture.
      await ctx.db
        .collection("service_settings")
        .updateOne({ _id: SERVICE_ID }, { $set: { slipFee: 0 } });
      if (uploadedFilename) {
        await fs
          .unlink(path.join(uploadsDir, uploadedFilename))
          .catch(() => {});
      }
    }
  });

  it("rejects a bulk job with a reason and refunds exactly once", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const staff = await createAndLogin(ctx, ctx.request, {
      role: "staff",
      emailVerified: true,
    });
    await fundWalletDirect(ctx, user.user._id, 12000);

    const submitted = await submitBulk(ctx.request, user.authHeader, {
      ids: "REJECT001, REJECT002",
      key: uniqueKey("bulk-reject"),
    });
    expect(submitted.status).toBe(201);
    expect(await getWalletKobo(ctx, user.user._id)).toBe(2000 * 100);
    const jobId = submitted.body.jobs[0].id;

    const claimed = await ctx.request
      .post(`/api/staff/queue/${jobId}/claim`)
      .set(staff.authHeader)
      .send({});
    expect(claimed.status).toBe(200);

    const rejected = await ctx.request
      .post(`/api/staff/queue/${jobId}/reject`)
      .set(staff.authHeader)
      .send({ reason: "Tracking ID was not found at NIMC." });
    expect(rejected.status).toBe(200);
    expect(rejected.body.request.status).toBe("rejected");
    expect(rejected.body.request.rejectionReason).toBe(
      "Tracking ID was not found at NIMC.",
    );
    expect(rejected.body.request.isBulkJob).toBe(true);
    expect(rejected.body.refundReference).toBe(`REFUND-${jobId}`);
    // Only the rejected job's fee is refunded; the second pending job stays paid.
    expect(rejected.body.balanceAfter).toBe(7000);
    expect(await getWalletKobo(ctx, user.user._id)).toBe(7000 * 100);

    const refundTransactions = await ctx.db
      .collection("transactions")
      .find({ userId: user.user._id, reason: "refund" })
      .toArray();
    expect(refundTransactions).toHaveLength(1);
    expect(refundTransactions[0].amountKobo).toBe(5000 * 100);
    expect(refundTransactions[0].idempotencyKey).toBe(`refund:${jobId}`);

    const secondReject = await ctx.request
      .post(`/api/staff/queue/${jobId}/reject`)
      .set(staff.authHeader)
      .send({ reason: "Trying to refund again." });
    expect(secondReject.status).toBe(409);

    // Even a direct replay of the refund helper cannot credit twice.
    const replay = await refundFailedRequest({
      db: ctx.db,
      client: ctx.client,
      logger: ctx.logger,
      requestId: toObjectId(jobId),
      userId: user.user._id,
      userRole: "user",
      service: { id: SERVICE_ID, name: "NIN Personalization" },
      amount: UNIT_PRICE,
      currency: "NGN",
    });
    expect(replay.replay).toBe(false);
    expect(
      await ctx.db
        .collection("transactions")
        .countDocuments({ userId: user.user._id, reason: "refund" }),
    ).toBe(1);
    expect(await getWalletKobo(ctx, user.user._id)).toBe(7000 * 100);

    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ reference: submitted.body.jobs[0].reference });
    expect(stored.status).toBe("rejected");
    expect(stored.refundReference).toBe(`REFUND-${jobId}`);

    const ownerList = await ctx.request
      .get("/api/bulk-jobs")
      .set(user.authHeader)
      .query({ serviceId: SERVICE_ID, status: "failed" });
    expect(ownerList.status).toBe(200);
    expect(ownerList.body.jobs).toHaveLength(1);
    expect(ownerList.body.jobs[0].status).toBe("rejected");
    expect(ownerList.body.jobs[0].rejectionReason).toBe(
      "Tracking ID was not found at NIMC.",
    );
    expect(ownerList.body.stats).toMatchObject({
      total: 2,
      failed: 1,
      processing: 1,
    });
    expect(JSON.stringify(ownerList.body)).not.toContain("REJECT001");
  });

  it("lets admins filter bulk jobs by service and update the slip fee through the service price endpoint", async () => {
    const admin = await createAndLogin(ctx, ctx.request, {
      role: "admin",
      emailVerified: true,
    });
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 5000);

    const submitted = await submitBulk(ctx.request, user.authHeader, {
      ids: "ADMIN0001",
      key: uniqueKey("bulk-admin"),
    });
    expect(submitted.status).toBe(201);

    try {
      const filtered = await ctx.request
        .get("/api/admin/bulk-jobs")
        .set(admin.authHeader)
        .query({ service: SERVICE_ID, search: "ADMIN0001" });
      expect(filtered.status).toBe(200);
      expect(filtered.body.jobs.length).toBeGreaterThanOrEqual(1);
      expect(filtered.body.jobs.every((job) => job.isBulkJob)).toBe(true);
      expect(filtered.body.jobs.every((job) => job.serviceId === SERVICE_ID)).toBe(true);
      expect(JSON.stringify(filtered.body)).not.toContain("ADMIN0001");

      const otherService = await ctx.request
        .get("/api/admin/bulk-jobs")
        .set(admin.authHeader)
        .query({ service: "nin-verification" });
      expect(otherService.status).toBe(200);
      expect(otherService.body.jobs).toHaveLength(0);

      const nonBulkFee = await ctx.request
        .post("/api/admin/bulk-jobs/slip-fee")
        .set(admin.authHeader)
        .send({ serviceId: "nin-verification", slipFee: 100 });
      expect(nonBulkFee.status).toBe(404);

      const updated = await ctx.request
        .post(`/api/admin/services/${SERVICE_ID}`)
        .set(admin.authHeader)
        .send({ price: UNIT_PRICE, slipFee: 350 });
      expect(updated.status).toBe(200);
      expect(updated.body.service.slipFee).toBe(350);

      const audits = await ctx.db
        .collection("audit_logs")
        .find({
          action: { $in: ["admin.service.updated", "admin.bulk_job.slip_fee_updated"] },
        })
        .sort({ createdAt: -1 })
        .toArray();
      expect(audits.some((entry) => entry.action === "admin.bulk_job.slip_fee_updated")).toBe(
        true,
      );
      expect(
        audits.some(
          (entry) =>
            entry.action === "admin.service.updated" &&
            entry.metadata?.after?.slipFee === 350,
        ),
      ).toBe(true);

      const services = await ctx.request.get("/api/services").set(user.authHeader);
      expect(
        services.body.services.find((entry) => entry.id === SERVICE_ID).bulk.slipFee,
      ).toBe(350);

      const nonAdminUpdate = await ctx.request
        .post(`/api/admin/services/${SERVICE_ID}`)
        .set(user.authHeader)
        .send({ price: UNIT_PRICE, slipFee: 0 });
      expect(nonAdminUpdate.status).toBe(403);
    } finally {
      await ctx.db
        .collection("service_settings")
        .updateOne({ _id: SERVICE_ID }, { $set: { slipFee: 0 } });
    }
  });
});
