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
import { redactExpiredSensitiveInputs } from "../src/services/serviceRequests.js";
import { toObjectId } from "../src/utils/ids.js";

const uploadsDir = fileURLToPath(new URL("../uploads/", import.meta.url));
const PERSONALIZATION = "nimc-nin-personalization";
const NIN_VALIDATION = "nimc-nin-validation";
const MOD_VALIDATION = "nimc-mod-validation";
const IPE = "nimc-ipe-clearance";
const ALL_ENABLED = `${PERSONALIZATION},${NIN_VALIDATION},${MOD_VALIDATION},${IPE}`;
const PDF_BYTES = Buffer.from(
  "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  "ascii",
);

const uniqueKey = (label) => `${label}-${Date.now()}-${randomUUID()}`;

const submitBulk = (request, authHeader, { ids, key, serviceId }) =>
  request
    .post("/api/bulk-jobs")
    .set(authHeader)
    .set("Idempotency-Key", key)
    .send({ serviceId, nins: ids });

const claimJob = (ctx, staff, jobId) =>
  ctx.request
    .post(`/api/staff/queue/${jobId}/claim`)
    .set(staff.authHeader)
    .send({});

const completeBulk = async (ctx, staff, jobId, fields = {}) => {
  let pending = ctx.request
    .post(`/api/staff/queue/${jobId}/complete`)
    .set(staff.authHeader);
  if (fields.result) {
    pending = pending.field("result", JSON.stringify(fields.result));
  }
  for (const key of ["name", "nin", "dateOfBirth", "oldTrackingId"]) {
    if (fields[key]) pending = pending.field(key, fields[key]);
  }
  if (fields.file) {
    pending = pending.attach("file", PDF_BYTES, {
      filename: "official-slip.pdf",
      contentType: "application/pdf",
    });
  }
  return pending;
};

const cleanupUploadedJobFile = async (ctx, jobId) => {
  const stored = await ctx.db
    .collection("service_requests")
    .findOne({ _id: toObjectId(jobId) });
  const filename = stored?.fileReference
    ? path.basename(stored.fileReference)
    : "";
  if (filename) {
    await fs.unlink(path.join(uploadsDir, filename)).catch(() => {});
  }
};

const findAudits = (ctx, action, resourceId) =>
  ctx.db
    .collection("audit_logs")
    .find({
      action,
      ...(resourceId ? { resourceId: toObjectId(resourceId) } : {}),
    })
    .toArray();

describe("bulk full-value access controls", () => {
  let ctx;
  let staff;
  let staff2;
  let admin;
  let owner;
  let other;
  const uploadedJobIds = [];

  beforeAll(async () => {
    ctx = await createTestContext({
      env: { ENABLED_NIMC_SERVICES: ALL_ENABLED },
    });
    staff = await createAndLogin(ctx, ctx.request, {
      role: "staff",
      emailVerified: true,
    });
    staff2 = await createAndLogin(ctx, ctx.request, {
      role: "staff",
      emailVerified: true,
    });
    admin = await createAndLogin(ctx, ctx.request, {
      role: "admin",
      emailVerified: true,
    });
    owner = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    other = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, owner.user._id, 100000);
    await fundWalletDirect(ctx, other.user._id, 100000);
  }, 120000);

  afterAll(async () => {
    for (const jobId of uploadedJobIds) {
      await cleanupUploadedJobFile(ctx, jobId);
    }
    await ctx.cleanup();
  }, 60000);

  it("lets only the owner reveal, copy full, and export full values for their own completed job while keeping defaults masked and audits value-free", async () => {
    const rawInput = "TRKOWNER12345";
    const rawName = "Owner Testname";
    const rawNin = "11223344556";
    const message = "Personalization completed for test.";

    const submitted = await submitBulk(ctx.request, owner.authHeader, {
      serviceId: PERSONALIZATION,
      ids: rawInput,
      key: uniqueKey("owner-full"),
    });
    expect(submitted.status).toBe(201);
    const jobId = submitted.body.jobs[0].id;

    const pendingSubmitted = await submitBulk(ctx.request, owner.authHeader, {
      serviceId: PERSONALIZATION,
      ids: "TRKPENDING1234",
      key: uniqueKey("owner-pending"),
    });
    expect(pendingSubmitted.status).toBe(201);
    const pendingJobId = pendingSubmitted.body.jobs[0].id;

    expect((await claimJob(ctx, staff, jobId)).status).toBe(200);
    const completed = await completeBulk(ctx, staff, jobId, {
      result: { title: "NIN Personalization completed", message },
      name: rawName,
      nin: rawNin,
      file: true,
    });
    expect(completed.status).toBe(200);
    uploadedJobIds.push(jobId);

    // Default list stays masked and carries explicit non-redacted retention flags.
    const list = await ctx.request
      .get("/api/bulk-jobs")
      .set(owner.authHeader)
      .query({ serviceId: PERSONALIZATION, limit: 100 });
    expect(list.status).toBe(200);
    const listed = list.body.jobs.find((job) => job.id === jobId);
    expect(listed).toBeTruthy();
    expect(listed.maskedInputs.trackingId).toMatch(/\*/);
    expect(listed.result.name).toMatch(/\*/);
    expect(listed.result.nin).toMatch(/\*/);
    expect(listed.inputRedacted).toBe(false);
    expect(listed.resultRedacted).toBe(false);
    expect(listed.retentionRedacted).toBe(false);
    expect(listed.redactedByRetention).toBe(false);
    expect(listed.retention).toEqual({
      redacted: false,
      inputRedacted: false,
      resultRedacted: false,
      message: null,
    });
    const listText = JSON.stringify(list.body);
    expect(listText).not.toContain(rawInput);
    expect(listText).not.toContain(rawName);
    expect(listText).not.toContain(rawNin);

    // Other users cannot reveal, copy, or export someone else's job.
    const foreignReveal = await ctx.request
      .post(`/api/bulk-jobs/${jobId}/reveal`)
      .set(other.authHeader);
    expect(foreignReveal.status).toBe(403);
    const foreignCopy = await ctx.request
      .post(`/api/bulk-jobs/${jobId}/copy-successful-full`)
      .set(other.authHeader);
    expect(foreignCopy.status).toBe(403);
    const missingJob = await ctx.request
      .post("/api/bulk-jobs/0123456789abcdef01234567/reveal")
      .set(owner.authHeader);
    expect(missingJob.status).toBe(404);

    // Only completed jobs can be revealed or copied in full.
    const pendingReveal = await ctx.request
      .post(`/api/bulk-jobs/${pendingJobId}/reveal`)
      .set(owner.authHeader);
    expect(pendingReveal.status).toBe(409);
    expect(pendingReveal.body.error.code).toBe("RESULT_NOT_AVAILABLE");
    const pendingCopy = await ctx.request
      .post(`/api/bulk-jobs/${pendingJobId}/copy-successful-full`)
      .set(owner.authHeader);
    expect(pendingCopy.status).toBe(409);
    expect(pendingCopy.body.error.code).toBe("RESULT_NOT_AVAILABLE");

    // Owner reveal returns the full input and result values.
    const reveal = await ctx.request
      .post(`/api/bulk-jobs/${jobId}/reveal`)
      .set(owner.authHeader);
    expect(reveal.status).toBe(200);
    expect(reveal.body.inputKey).toBe("trackingId");
    expect(reveal.body.input).toBe(rawInput);
    expect(reveal.body.result.name).toBe(rawName);
    expect(reveal.body.result.nin).toBe(rawNin);
    expect(reveal.body.result.message).toBe(message);
    expect(reveal.body.fields).toEqual(
      expect.arrayContaining(["name", "nin"]),
    );
    const revealAlias = await ctx.request
      .post(`/api/bulk-jobs/${jobId}/reveal-result`)
      .set(owner.authHeader);
    expect(revealAlias.status).toBe(200);
    expect(revealAlias.body.input).toBe(rawInput);
    expect(revealAlias.body.result.nin).toBe(rawNin);

    const revealAudits = await findAudits(
      ctx,
      "bulk_job.result_revealed",
      jobId,
    );
    expect(revealAudits).toHaveLength(2);
    const revealAuditText = JSON.stringify(revealAudits);
    expect(revealAuditText).not.toContain(rawInput);
    expect(revealAuditText).not.toContain(rawName);
    expect(revealAuditText).not.toContain(rawNin);
    expect(revealAudits[0].metadata).toMatchObject({
      serviceId: PERSONALIZATION,
      inputKey: "trackingId",
      accessType: "result_reveal",
    });
    expect(revealAudits[0].metadata.resultFields).toEqual(
      expect.arrayContaining(["name", "nin"]),
    );

    // Owner per-job full copy.
    const copyJob = await ctx.request
      .post(`/api/bulk-jobs/${jobId}/copy-successful-full`)
      .set(owner.authHeader);
    expect(copyJob.status).toBe(200);
    expect(copyJob.body.input).toBe(rawInput);
    expect(copyJob.body.result.name).toBe(rawName);
    expect(copyJob.body.result.nin).toBe(rawNin);
    expect(copyJob.body.text).toBe([rawInput, rawName, rawNin].join("\t"));

    // Owner service-level full copy includes only their own completed jobs.
    const copyService = await ctx.request
      .post("/api/bulk-jobs/copy-successful-full")
      .set(owner.authHeader)
      .send({ serviceId: PERSONALIZATION });
    expect(copyService.status).toBe(200);
    expect(copyService.body.count).toBe(1);
    expect(copyService.body.text).toBe([rawInput, rawName, rawNin].join("\t"));
    const otherCopy = await ctx.request
      .post("/api/bulk-jobs/copy-successful-full")
      .set(other.authHeader)
      .send({ serviceId: PERSONALIZATION });
    expect(otherCopy.status).toBe(200);
    expect(otherCopy.body.count).toBe(0);
    expect(otherCopy.body.text).toBe("");

    const copyAudits = await findAudits(
      ctx,
      "bulk_job.copy_successful_full",
    );
    expect(copyAudits.length).toBeGreaterThanOrEqual(3);
    const copyAuditText = JSON.stringify(copyAudits);
    expect(copyAuditText).not.toContain(rawInput);
    expect(copyAuditText).not.toContain(rawName);
    expect(copyAuditText).not.toContain(rawNin);

    // Owner full-value CSV (POST and GET) includes only successful values.
    const exportPost = await ctx.request
      .post("/api/bulk-jobs/export-successful-full")
      .set(owner.authHeader)
      .send({ serviceId: PERSONALIZATION });
    expect(exportPost.status).toBe(200);
    expect(exportPost.body.count).toBe(1);
    expect(exportPost.body.csv).toContain(
      "Reference,Service,Tracking ID,Status,Amount,Currency,Name,NIN,Message,Slip available,Created at,Updated at",
    );
    expect(exportPost.body.csv).toContain(rawInput);
    expect(exportPost.body.csv).toContain(rawName);
    expect(exportPost.body.csv).toContain(rawNin);
    expect(exportPost.body.csv).not.toContain("*");
    expect(exportPost.body.csv).not.toContain("TRKPENDING1234");

    const exportGet = await ctx.request
      .get("/api/bulk-jobs/export-successful-full")
      .set(owner.authHeader)
      .query({ serviceId: PERSONALIZATION });
    expect(exportGet.status).toBe(200);
    expect(exportGet.body.count).toBe(1);
    expect(exportGet.body.csv).toContain(rawInput);

    const exportAudits = await findAudits(
      ctx,
      "bulk_job.export_successful_full",
    );
    expect(exportAudits).toHaveLength(2);
    const exportAuditText = JSON.stringify(exportAudits);
    expect(exportAuditText).not.toContain(rawInput);
    expect(exportAuditText).not.toContain(rawName);
    expect(exportAuditText).not.toContain(rawNin);
    expect(exportAudits[0].metadata).toMatchObject({
      serviceId: PERSONALIZATION,
      count: 1,
      format: "csv",
      accessType: "successful_export_full",
    });

    // Masked default copy endpoint keeps its prior contract (not supported here).
    const maskedCopy = await ctx.request
      .post("/api/bulk-jobs/copy-successful")
      .set(owner.authHeader)
      .send({ serviceId: PERSONALIZATION });
    expect(maskedCopy.status).toBe(400);
    expect(maskedCopy.body.error.code).toBe("COPY_SUCCESSFUL_NOT_SUPPORTED");
  });

  it("lets only assigned staff or admins reveal and copy full bulk inputs, with value-free audits and 403s for everyone else", async () => {
    const rawNin = "22233344455";
    const rawDob = "1991-02-03";
    const submitted = await submitBulk(ctx.request, owner.authHeader, {
      serviceId: NIN_VALIDATION,
      ids: rawNin,
      key: uniqueKey("staff-access"),
    });
    expect(submitted.status).toBe(201);
    const jobId = submitted.body.jobs[0].id;
    expect((await claimJob(ctx, staff, jobId)).status).toBe(200);

    // Unassigned staff and customers get 403 on every input access endpoint.
    for (const request of [
      ctx.request.get(`/api/staff/queue/${jobId}/inputs`).set(staff2.authHeader),
      ctx.request
        .post(`/api/staff/queue/${jobId}/reveal-input`)
        .set(staff2.authHeader),
      ctx.request
        .get(`/api/staff/queue/${jobId}/copy-input`)
        .set(staff2.authHeader),
      ctx.request
        .post(`/api/staff/queue/${jobId}/reveal-input`)
        .set(owner.authHeader),
    ]) {
      const response = await request;
      expect(response.status).toBe(403);
    }

    // Assigned staff can reveal and copy the full input.
    const reveal = await ctx.request
      .post(`/api/staff/queue/${jobId}/reveal-input`)
      .set(staff.authHeader);
    expect(reveal.status).toBe(200);
    expect(reveal.body.inputKey).toBe("nin");
    expect(reveal.body.input).toBe(rawNin);
    expect(reveal.body.inputs).toEqual({ nin: rawNin });

    const copy = await ctx.request
      .get(`/api/staff/queue/${jobId}/copy-input`)
      .set(staff.authHeader);
    expect(copy.status).toBe(200);
    expect(copy.body.input).toBe(rawNin);

    const inputs = await ctx.request
      .get(`/api/staff/queue/${jobId}/inputs`)
      .set(staff.authHeader);
    expect(inputs.status).toBe(200);
    expect(inputs.body.inputs.nin).toBe(rawNin);

    // Complete the validation job to exercise result exposure boundaries.
    const completed = await completeBulk(ctx, staff, jobId, {
      result: { title: "NIN Validation completed", message: "Validated." },
      dateOfBirth: rawDob,
    });
    expect(completed.status).toBe(200);
    expect(completed.body.request.result.dateOfBirth).toMatch(/\*/);

    const list = await ctx.request
      .get("/api/bulk-jobs")
      .set(owner.authHeader)
      .query({ serviceId: NIN_VALIDATION });
    const listedText = JSON.stringify(list.body);
    expect(listedText).not.toContain(rawNin);
    expect(listedText).not.toContain(rawDob);

    // Owner reveal returns the validation result (DOB) and input.
    const ownerReveal = await ctx.request
      .post(`/api/bulk-jobs/${jobId}/reveal`)
      .set(owner.authHeader);
    expect(ownerReveal.status).toBe(200);
    expect(ownerReveal.body.input).toBe(rawNin);
    expect(ownerReveal.body.result.dateOfBirth).toBe(rawDob);

    // Admin can reveal and copy any bulk job's full input.
    const adminReveal = await ctx.request
      .post(`/api/admin/bulk-jobs/${jobId}/reveal-input`)
      .set(admin.authHeader);
    expect(adminReveal.status).toBe(200);
    expect(adminReveal.body.inputKey).toBe("nin");
    expect(adminReveal.body.input).toBe(rawNin);
    expect(JSON.stringify(adminReveal.body.job)).not.toContain(rawNin);
    const adminCopy = await ctx.request
      .get(`/api/admin/bulk-jobs/${jobId}/copy-input`)
      .set(admin.authHeader);
    expect(adminCopy.status).toBe(200);
    expect(adminCopy.body.input).toBe(rawNin);

    // Staff and customers cannot use admin endpoints.
    const staffAdminRoute = await ctx.request
      .post(`/api/admin/bulk-jobs/${jobId}/reveal-input`)
      .set(staff.authHeader);
    expect(staffAdminRoute.status).toBe(403);
    const ownerAdminRoute = await ctx.request
      .get(`/api/admin/bulk-jobs/${jobId}/copy-input`)
      .set(owner.authHeader);
    expect(ownerAdminRoute.status).toBe(403);

    // Audits contain metadata only, never raw input values.
    const staffRevealAudits = await findAudits(
      ctx,
      "bulk_job.input_revealed",
      jobId,
    );
    expect(staffRevealAudits).toHaveLength(1);
    expect(staffRevealAudits[0].metadata).toMatchObject({
      serviceId: NIN_VALIDATION,
      inputKey: "nin",
      accessType: "reveal",
    });
    const staffCopyAudits = await findAudits(ctx, "bulk_job.input_copied", jobId);
    expect(staffCopyAudits).toHaveLength(1);
    const adminRevealAudits = await findAudits(
      ctx,
      "admin.bulk_job.input_revealed",
      jobId,
    );
    expect(adminRevealAudits).toHaveLength(1);
    const adminCopyAudits = await findAudits(
      ctx,
      "admin.bulk_job.input_copied",
      jobId,
    );
    expect(adminCopyAudits).toHaveLength(1);
    const inputAuditText = JSON.stringify([
      ...staffRevealAudits,
      ...staffCopyAudits,
      ...adminRevealAudits,
      ...adminCopyAudits,
    ]);
    expect(inputAuditText).not.toContain(rawNin);
    expect(inputAuditText).not.toContain(rawDob);

    // IPE Clearance uses the "input" key and the same access rules.
    const rawIpeInput = "IPEABCDEF123456";
    const ipeSubmitted = await submitBulk(ctx.request, owner.authHeader, {
      serviceId: IPE,
      ids: rawIpeInput,
      key: uniqueKey("staff-ipe"),
    });
    expect(ipeSubmitted.status).toBe(201);
    const ipeJobId = ipeSubmitted.body.jobs[0].id;
    expect((await claimJob(ctx, staff, ipeJobId)).status).toBe(200);
    const ipeReveal = await ctx.request
      .post(`/api/staff/queue/${ipeJobId}/reveal-input`)
      .set(staff.authHeader);
    expect(ipeReveal.status).toBe(200);
    expect(ipeReveal.body.inputKey).toBe("input");
    expect(ipeReveal.body.input).toBe(rawIpeInput);
  });

  it("clearly flags retention-redacted records and refuses all full-value access with a retention message", async () => {
    const rawInput = "IPEZZZ123456789";
    const rawOldTracking = "OLDTRK123456";
    const rawNin = "33445566778";

    const submitted = await submitBulk(ctx.request, owner.authHeader, {
      serviceId: IPE,
      ids: rawInput,
      key: uniqueKey("retention-ipe"),
    });
    expect(submitted.status).toBe(201);
    const jobId = submitted.body.jobs[0].id;
    expect((await claimJob(ctx, staff, jobId)).status).toBe(200);
    const completed = await completeBulk(ctx, staff, jobId, {
      result: { title: "IPE Clearance completed", message: "Clearance issued." },
      oldTrackingId: rawOldTracking,
      nin: rawNin,
    });
    expect(completed.status).toBe(200);

    // Simulate an old record and run the retention redactor.
    const oldDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    await ctx.db.collection("service_requests").updateOne(
      { _id: toObjectId(jobId) },
      { $set: { createdAt: oldDate, completedAt: oldDate } },
    );
    const redactedCount = await redactExpiredSensitiveInputs(ctx.db, {
      retentionDays: 3,
      pinRetentionDays: 90,
      now: new Date(),
    });
    expect(redactedCount).toBeGreaterThanOrEqual(1);

    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ _id: toObjectId(jobId) });
    expect(stored.maskedInputs.input).toMatchObject({
      encrypted: true,
      redacted: true,
      masked: "[REDACTED]",
    });
    expect(stored.maskedInputs.input).not.toHaveProperty("iv");
    expect(stored.maskedInputs.input).not.toHaveProperty("data");
    expect(stored.maskedInputs.input).not.toHaveProperty("authTag");
    for (const key of ["oldTrackingId", "nin"]) {
      expect(stored.result[key]).toMatchObject({
        encrypted: true,
        redacted: true,
        masked: "[REDACTED]",
      });
      expect(stored.result[key]).not.toHaveProperty("iv");
      expect(stored.result[key]).not.toHaveProperty("data");
      expect(stored.result[key]).not.toHaveProperty("authTag");
    }
    const storedText = JSON.stringify(stored);
    expect(storedText).not.toContain(rawInput);
    expect(storedText).not.toContain(rawOldTracking);
    expect(storedText).not.toContain(rawNin);
    expect(stored.bulkResultRedactedAt).toBeTruthy();
    expect(stored.sensitiveInputsRedactedAt).toBeTruthy();

    // Lists are masked and clearly say the record was redacted by retention.
    const list = await ctx.request
      .get("/api/bulk-jobs")
      .set(owner.authHeader)
      .query({ serviceId: IPE, limit: 100 });
    expect(list.status).toBe(200);
    const listed = list.body.jobs.find((job) => job.id === jobId);
    expect(listed).toBeTruthy();
    expect(listed.inputMasked).toBe("[REDACTED]");
    expect(listed.result.oldTrackingId).toBe("[REDACTED]");
    expect(listed.result.nin).toBe("[REDACTED]");
    expect(listed.inputRedacted).toBe(true);
    expect(listed.resultRedacted).toBe(true);
    expect(listed.retentionRedacted).toBe(true);
    expect(listed.redactedByRetention).toBe(true);
    expect(listed.retention).toMatchObject({
      redacted: true,
      inputRedacted: true,
      resultRedacted: true,
    });
    expect(listed.retention.message).toMatch(/redacted by the retention policy/i);
    const listText = JSON.stringify(list.body);
    expect(listText).not.toContain(rawInput);
    expect(listText).not.toContain(rawOldTracking);
    expect(listText).not.toContain(rawNin);

    const expectRetentionConflict = (response) => {
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("REDACTED_BY_RETENTION");
      expect(response.body.error.message).toMatch(
        /redacted by the retention policy/i,
      );
    };

    // Owner full-value endpoints refuse and explain the retention redaction.
    expectRetentionConflict(
      await ctx.request
        .post(`/api/bulk-jobs/${jobId}/reveal`)
        .set(owner.authHeader),
    );
    expectRetentionConflict(
      await ctx.request
        .post(`/api/bulk-jobs/${jobId}/copy-successful-full`)
        .set(owner.authHeader),
    );
    expectRetentionConflict(
      await ctx.request
        .post("/api/bulk-jobs/copy-successful-full")
        .set(owner.authHeader)
        .send({ serviceId: IPE }),
    );
    expectRetentionConflict(
      await ctx.request
        .post("/api/bulk-jobs/export-successful-full")
        .set(owner.authHeader)
        .send({ serviceId: IPE }),
    );

    // Assigned staff and admin receive the same explicit retention conflict.
    expectRetentionConflict(
      await ctx.request
        .post(`/api/staff/queue/${jobId}/reveal-input`)
        .set(staff.authHeader),
    );
    expectRetentionConflict(
      await ctx.request
        .get(`/api/staff/queue/${jobId}/copy-input`)
        .set(staff.authHeader),
    );
    expectRetentionConflict(
      await ctx.request
        .get(`/api/staff/queue/${jobId}/inputs`)
        .set(staff.authHeader),
    );
    expectRetentionConflict(
      await ctx.request
        .post(`/api/admin/bulk-jobs/${jobId}/reveal-input`)
        .set(admin.authHeader),
    );
    expectRetentionConflict(
      await ctx.request
        .get(`/api/admin/bulk-jobs/${jobId}/copy-input`)
        .set(admin.authHeader),
    );

    // Authorization still wins over retention: unassigned staff get 403.
    const unassignedReveal = await ctx.request
      .post(`/api/staff/queue/${jobId}/reveal-input`)
      .set(staff2.authHeader);
    expect(unassignedReveal.status).toBe(403);
    const unassignedInputs = await ctx.request
      .get(`/api/staff/queue/${jobId}/inputs`)
      .set(staff2.authHeader);
    expect(unassignedInputs.status).toBe(403);

    // The default masked copy endpoint stays masked and never leaks raw values.
    const maskedCopy = await ctx.request
      .post("/api/bulk-jobs/copy-successful")
      .set(owner.authHeader)
      .send({ serviceId: IPE });
    expect(maskedCopy.status).toBe(200);
    expect(maskedCopy.body.text).toContain("[REDACTED]");
    expect(maskedCopy.body.text).not.toContain(rawInput);
    expect(maskedCopy.body.text).not.toContain(rawOldTracking);
    expect(maskedCopy.body.text).not.toContain(rawNin);

    // No raw values reach logs or audit records for any sensitive action.
    const logsText = ctx.logs.join("\n");
    expect(logsText).not.toContain(rawInput);
    expect(logsText).not.toContain(rawOldTracking);
    expect(logsText).not.toContain(rawNin);
  });

  it("rate limits sensitive reveal, copy, and full export actions per user and scope", async () => {
    const limited = buildApp(ctx, {
      env: {
        ENABLED_NIMC_SERVICES: ALL_ENABLED,
        SENSITIVE_ACCESS_RATE_LIMIT_MAX: "2",
      },
    });
    const limitedOwner = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
    });
    await fundWalletDirect(ctx, limitedOwner.user._id, 50000);

    const submitted = await submitBulk(ctx.request, limitedOwner.authHeader, {
      serviceId: PERSONALIZATION,
      ids: "TRKRATELIMIT1",
      key: uniqueKey("rate-limit-owner"),
    });
    expect(submitted.status).toBe(201);
    const jobId = submitted.body.jobs[0].id;
    expect((await claimJob(ctx, staff, jobId)).status).toBe(200);
    const completed = await completeBulk(ctx, staff, jobId, {
      result: { title: "NIN Personalization completed", message: "Done." },
      name: "Rate Limit Name",
      nin: "44556677889",
      file: true,
    });
    expect(completed.status).toBe(200);
    uploadedJobIds.push(jobId);

    const first = await limited.request
      .post(`/api/bulk-jobs/${jobId}/reveal`)
      .set(limitedOwner.authHeader);
    expect(first.status).toBe(200);
    const second = await limited.request
      .post(`/api/bulk-jobs/${jobId}/reveal`)
      .set(limitedOwner.authHeader);
    expect(second.status).toBe(200);
    const third = await limited.request
      .post(`/api/bulk-jobs/${jobId}/reveal`)
      .set(limitedOwner.authHeader);
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe("RATE_LIMITED");

    // A different scope (full copy) still has its own budget for the same user.
    const copy = await limited.request
      .post(`/api/bulk-jobs/${jobId}/copy-successful-full`)
      .set(limitedOwner.authHeader);
    expect(copy.status).toBe(200);
    const exportOne = await limited.request
      .post("/api/bulk-jobs/export-successful-full")
      .set(limitedOwner.authHeader)
      .send({ serviceId: PERSONALIZATION });
    expect(exportOne.status).toBe(200);
    const exportTwo = await limited.request
      .post("/api/bulk-jobs/export-successful-full")
      .set(limitedOwner.authHeader)
      .send({ serviceId: PERSONALIZATION });
    expect(exportTwo.status).toBe(200);
    const exportThree = await limited.request
      .post("/api/bulk-jobs/export-successful-full")
      .set(limitedOwner.authHeader)
      .send({ serviceId: PERSONALIZATION });
    expect(exportThree.status).toBe(429);
    expect(exportThree.body.error.code).toBe("RATE_LIMITED");

    // Staff input access is limited too, using the shared staff input scope.
    const staffJob = await submitBulk(ctx.request, limitedOwner.authHeader, {
      serviceId: MOD_VALIDATION,
      ids: "55667788990",
      key: uniqueKey("rate-limit-staff"),
    });
    expect(staffJob.status).toBe(201);
    const staffJobId = staffJob.body.jobs[0].id;
    expect((await claimJob(ctx, staff2, staffJobId)).status).toBe(200);
    const staffRevealOne = await limited.request
      .post(`/api/staff/queue/${staffJobId}/reveal-input`)
      .set(staff2.authHeader);
    expect(staffRevealOne.status).toBe(200);
    const staffRevealTwo = await limited.request
      .get(`/api/staff/queue/${staffJobId}/copy-input`)
      .set(staff2.authHeader);
    expect(staffRevealTwo.status).toBe(200);
    const staffRevealThree = await limited.request
      .post(`/api/staff/queue/${staffJobId}/reveal-input`)
      .set(staff2.authHeader);
    expect(staffRevealThree.status).toBe(429);
    expect(staffRevealThree.body.error.code).toBe("RATE_LIMITED");

    // Admin input access is limited under its own scope.
    const adminRevealOne = await limited.request
      .post(`/api/admin/bulk-jobs/${staffJobId}/reveal-input`)
      .set(admin.authHeader);
    expect(adminRevealOne.status).toBe(200);
    const adminRevealTwo = await limited.request
      .get(`/api/admin/bulk-jobs/${staffJobId}/copy-input`)
      .set(admin.authHeader);
    expect(adminRevealTwo.status).toBe(200);
    const adminRevealThree = await limited.request
      .post(`/api/admin/bulk-jobs/${staffJobId}/reveal-input`)
      .set(admin.authHeader);
    expect(adminRevealThree.status).toBe(429);
    expect(adminRevealThree.body.error.code).toBe("RATE_LIMITED");
  });
});
