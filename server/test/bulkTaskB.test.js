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
import { hashSensitiveValue } from "../src/utils/hash.js";
import { toObjectId } from "../src/utils/ids.js";

const uploadsDir = fileURLToPath(new URL("../uploads/", import.meta.url));
const NIN_VALIDATION = "nimc-nin-validation";
const MOD_VALIDATION = "nimc-mod-validation";
const IPE = "nimc-ipe-clearance";
const PERSONALIZATION = "nimc-nin-personalization";
const BOTH_ENABLED = `${NIN_VALIDATION},${MOD_VALIDATION},${IPE}`;
const PDF_BYTES = Buffer.from(
  "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  "ascii",
);
const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("mod-validation-result", "ascii"),
]);
const UPLOAD_FILES = Object.freeze({
  pdf: {
    bytes: PDF_BYTES,
    filename: "official-slip.pdf",
    contentType: "application/pdf",
  },
  png: {
    bytes: PNG_BYTES,
    filename: "mod-validation-result.png",
    contentType: "image/png",
  },
});

const uniqueKey = (label) => `${label}-${Date.now()}-${randomUUID()}`;

const makeNins = (count) =>
  Array.from({ length: count }, (_, index) =>
    String(10000000000 + index + 1).slice(0, 11),
  );

const getWalletKobo = async (ctx, userId) =>
  (await ctx.db.collection("wallets").findOne({ userId })).balanceKobo;

const submitBulk = (request, authHeader, { ids, key, serviceId }) =>
  request
    .post("/api/bulk-jobs")
    .set(authHeader)
    .set("Idempotency-Key", key)
    .send({ serviceId, nins: ids });

const completeBulk = async (ctx, staff, jobId, fields = {}) => {
  let pending = ctx.request
    .post(`/api/staff/queue/${jobId}/complete`)
    .set(staff.authHeader);
  if (fields.result) pending = pending.field("result", JSON.stringify(fields.result));
  for (const key of ["name", "nin", "dateOfBirth", "oldTrackingId"]) {
    if (fields[key]) pending = pending.field(key, fields[key]);
  }
  if (fields.file) {
    const file = typeof fields.file === "string"
      ? UPLOAD_FILES[fields.file]
      : fields.file;
    pending = pending.attach("file", file.bytes, {
      filename: file.filename,
      contentType: file.contentType,
    });
  }
  return pending;
};

const completeWithSlip = (ctx, staff, jobId, fields = {}) =>
  completeBulk(ctx, staff, jobId, { ...fields, file: "pdf" });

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

describe("Task B bulk services: NIN Validation, Mod Validation, and IPE Clearance", () => {
  let ctx;
  let staff;
  let admin;
  const uploadedJobIds = [];

  beforeAll(async () => {
    ctx = await createTestContext({
      env: { ENABLED_NIMC_SERVICES: BOTH_ENABLED },
    });
    staff = await createAndLogin(ctx, ctx.request, {
      role: "staff",
      emailVerified: true,
    });
    admin = await createAndLogin(ctx, ctx.request, {
      role: "admin",
      emailVerified: true,
    });
  }, 120000);

  afterAll(async () => {
    for (const jobId of uploadedJobIds) {
      await cleanupUploadedJobFile(ctx, jobId);
    }
    await ctx.cleanup();
  }, 60000);

  it("locks each service independently via ENABLED_NIMC_SERVICES and exposes service-specific bulk metadata", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 50000);

    const lockedApp = buildApp(ctx, {
      env: { ENABLED_NIMC_SERVICES: "" },
    });
    const personalizationOnly = buildApp(ctx, {
      env: { ENABLED_NIMC_SERVICES: PERSONALIZATION },
    });
    const validationOnly = buildApp(ctx, {
      env: { ENABLED_NIMC_SERVICES: NIN_VALIDATION },
    });
    const modOnly = buildApp(ctx, {
      env: { ENABLED_NIMC_SERVICES: MOD_VALIDATION },
    });
    const ipeOnly = buildApp(ctx, {
      env: { ENABLED_NIMC_SERVICES: IPE },
    });

    const lockedServices = await lockedApp.request
      .get("/api/services")
      .set(user.authHeader);
    expect(lockedServices.status).toBe(200);
    const lockedById = Object.fromEntries(
      lockedServices.body.services.map((entry) => [entry.id, entry]),
    );
    for (const serviceId of [NIN_VALIDATION, MOD_VALIDATION, IPE]) {
      expect(lockedById[serviceId].enabled).toBe(false);
      expect(lockedById[serviceId].available).toBe(false);
      expect(lockedById[serviceId].disabledReason).toMatch(/NIMC licence/);
    }
    const expectedValidationBulk = {
      inputKey: "nin",
      inputLabel: "NIN",
      inputColumnLabel: "NIN masked",
      maxIdsPerSubmission: 100,
      trackingIdPattern: "^\\d{11}$",
      columns: ["sn", "input", "status", "dob", "message", "date", "actions"],
      csvModes: ["success", "failed", "all"],
      copySuccessful: false,
      requiresSlip: false,
      requiresDateOfBirth: true,
    };
    expect(lockedById[NIN_VALIDATION].bulk).toMatchObject(
      expectedValidationBulk,
    );
    expect(lockedById[MOD_VALIDATION].bulk).toMatchObject(
      expectedValidationBulk,
    );
    expect(lockedById[NIN_VALIDATION].price).toBe(1000);
    expect(lockedById[MOD_VALIDATION].price).toBe(1500);
    expect(lockedById[IPE].bulk).toMatchObject({
      inputKey: "input",
      inputLabel: "Input",
      inputColumnLabel: "Input masked",
      maxIdsPerSubmission: 100,
      trackingIdPattern: "^[A-Za-z0-9]{15}$",
      columns: ["input", "status", "oldTrackingId", "nin", "message", "date"],
      csvModes: ["all"],
      copySuccessful: true,
    });

    // Enabling another NIMC service must not unlock these services.
    for (const [built, serviceId] of [
      [lockedApp, NIN_VALIDATION],
      [lockedApp, MOD_VALIDATION],
      [lockedApp, IPE],
      [personalizationOnly, NIN_VALIDATION],
      [personalizationOnly, MOD_VALIDATION],
      [personalizationOnly, IPE],
      [validationOnly, MOD_VALIDATION],
      [validationOnly, IPE],
      [modOnly, NIN_VALIDATION],
      [modOnly, IPE],
      [ipeOnly, NIN_VALIDATION],
      [ipeOnly, MOD_VALIDATION],
    ]) {
      const denied = await submitBulk(built.request, user.authHeader, {
        serviceId,
        ids: serviceId === IPE ? "IPE1234567890AB" : "12345678901",
        key: uniqueKey("taskb-locked"),
      });
      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe("NIMC_LICENCE_REQUIRED");
    }

    // copy-successful also respects the server-side lock.
    const lockedCopy = await ipeOnly.request
      .get("/api/services")
      .set(user.authHeader);
    expect(
      lockedCopy.body.services.find((entry) => entry.id === IPE).enabled,
    ).toBe(true);
    expect(
      lockedCopy.body.services.find((entry) => entry.id === NIN_VALIDATION)
        .enabled,
    ).toBe(false);

    const copyLocked = await validationOnly.request
      .post("/api/bulk-jobs/copy-successful")
      .set(user.authHeader)
      .send({ serviceId: IPE });
    expect(copyLocked.status).toBe(403);
    expect(copyLocked.body.error.code).toBe("NIMC_LICENCE_REQUIRED");

    for (const validationId of [NIN_VALIDATION, MOD_VALIDATION]) {
      const copyUnsupported = await ctx.request
        .post("/api/bulk-jobs/copy-successful")
        .set(user.authHeader)
        .send({ serviceId: validationId });
      expect(copyUnsupported.status).toBe(400);
      expect(copyUnsupported.body.error.code).toBe(
        "COPY_SUCCESSFUL_NOT_SUPPORTED",
      );
    }

    expect(await getWalletKobo(ctx, user.user._id)).toBe(50000 * 100);
    expect(
      await ctx.db
        .collection("service_requests")
        .countDocuments({ userId: user.user._id }),
    ).toBe(0);
  });

  it("submits NIN Validation NINs in bulk with validation, dedupe, encryption, owner isolation, idempotency, and all-or-nothing debits", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const intruder = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
    });
    await fundWalletDirect(ctx, user.user._id, 500000);

    const invalid = await submitBulk(ctx.request, user.authHeader, {
      serviceId: NIN_VALIDATION,
      ids: "12345, 1234567890A, valid-enough, 12345678901",
      key: uniqueKey("val-invalid"),
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    expect(invalid.body.error.details.invalidCount).toBe(3);

    const tooMany = await submitBulk(ctx.request, user.authHeader, {
      serviceId: NIN_VALIDATION,
      ids: makeNins(101).join("\n"),
      key: uniqueKey("val-too-many"),
    });
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error.details.fields.trackingIds).toMatch(/100/);
    expect(await getWalletKobo(ctx, user.user._id)).toBe(500000 * 100);
    expect(
      await ctx.db
        .collection("service_requests")
        .countDocuments({ userId: user.user._id }),
    ).toBe(0);

    const [firstNin, secondNin] = ["12345678901", "10987654321"];
    const key = uniqueKey("val-valid");
    const submitted = await submitBulk(ctx.request, user.authHeader, {
      serviceId: NIN_VALIDATION,
      ids: ` ${firstNin}, ${firstNin}\n${secondNin}\t${firstNin} `,
      key,
    });
    expect(submitted.status).toBe(201);
    expect(submitted.body.count).toBe(2);
    expect(submitted.body.unitPrice).toBe(1000);
    expect(submitted.body.total).toBe(2000);
    expect(submitted.body.serviceId).toBe(NIN_VALIDATION);
    expect(submitted.body.jobs).toHaveLength(2);
    const submittedText = JSON.stringify(submitted.body);
    expect(submittedText).not.toContain(firstNin);
    expect(submittedText).not.toContain(secondNin);
    for (const job of submitted.body.jobs) {
      expect(job.status).toBe("pending");
      expect(job.inputKey).toBe("nin");
      expect(job.inputMasked).toMatch(/\*/);
      expect(job.ninMasked).toBe(job.inputMasked);
      expect(job.maskedInputs.nin).toBe(job.inputMasked);
      expect(job.trackingIdMasked).toBeUndefined();
    }
    expect(await getWalletKobo(ctx, user.user._id)).toBe(498000 * 100);
    const debits = await ctx.db
      .collection("transactions")
      .find({ userId: user.user._id, type: "debit", reason: "service_purchase" })
      .toArray();
    expect(debits).toHaveLength(2);
    expect(debits.every((debit) => debit.amountKobo === 1000 * 100)).toBe(true);

    const storedJobs = await ctx.db
      .collection("service_requests")
      .find({ userId: user.user._id, requestType: "bulk_job" })
      .toArray();
    expect(storedJobs).toHaveLength(2);
    const storedText = JSON.stringify(storedJobs);
    expect(storedText).not.toContain(firstNin);
    expect(storedText).not.toContain(secondNin);
    const expectedHashes = [firstNin, secondNin].map((nin) =>
      hashSensitiveValue(nin, ctx.config.identifierHashSecret),
    );
    for (const doc of storedJobs) {
      expect(doc.maskedInputs.nin.encrypted).toBe(true);
      expect(typeof doc.maskedInputs.nin.iv).toBe("string");
      expect(typeof doc.maskedInputs.nin.data).toBe("string");
      expect(typeof doc.maskedInputs.nin.authTag).toBe("string");
      expect(doc.maskedInputs.trackingId).toBeUndefined();
      expect(doc.inputHash).toBeTypeOf("string");
      expect(expectedHashes).toContain(doc.trackingIdHash);
    }

    // Exact search uses the stored hash, not a plaintext substring match.
    const exact = await ctx.request
      .get("/api/bulk-jobs")
      .set(user.authHeader)
      .query({ serviceId: NIN_VALIDATION, search: secondNin });
    expect(exact.status).toBe(200);
    expect(exact.body.jobs).toHaveLength(1);
    expect(exact.body.jobs[0].id).toBe(submitted.body.jobs[1].id);
    expect(JSON.stringify(exact.body)).not.toContain(secondNin);
    const partial = await ctx.request
      .get("/api/bulk-jobs")
      .set(user.authHeader)
      .query({ serviceId: NIN_VALIDATION, search: secondNin.slice(0, 8) });
    expect(partial.status).toBe(200);
    expect(partial.body.jobs).toHaveLength(0);

    // Check status accepts the generic `input` field (and the legacy alias).
    const checked = await ctx.request
      .post("/api/bulk-jobs/check-status")
      .set(user.authHeader)
      .send({ serviceId: NIN_VALIDATION, input: secondNin });
    expect(checked.status).toBe(200);
    expect(checked.body.job.id).toBe(submitted.body.jobs[1].id);
    expect(JSON.stringify(checked.body)).not.toContain(secondNin);

    // Idempotent replay never charges or creates duplicate jobs.
    const replay = await submitBulk(ctx.request, user.authHeader, {
      serviceId: NIN_VALIDATION,
      ids: "99999999999, 88888888888, 77777777777",
      key,
    });
    expect(replay.status).toBe(200);
    expect(replay.body.idempotentReplay).toBe(true);
    expect(replay.body.jobs).toHaveLength(2);
    expect(await getWalletKobo(ctx, user.user._id)).toBe(498000 * 100);

    // Owner isolation.
    const intruderList = await ctx.request
      .get("/api/bulk-jobs")
      .set(intruder.authHeader)
      .query({ serviceId: NIN_VALIDATION });
    expect(intruderList.status).toBe(200);
    expect(intruderList.body.jobs).toHaveLength(0);
    const intruderCheck = await ctx.request
      .post("/api/bulk-jobs/check-status")
      .set(intruder.authHeader)
      .send({ serviceId: NIN_VALIDATION, input: firstNin });
    expect(intruderCheck.status).toBe(404);

    // All-or-nothing when the wallet cannot cover every NIN.
    const lowBalance = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
    });
    await fundWalletDirect(ctx, lowBalance.user._id, 1500);
    const insufficient = await submitBulk(ctx.request, lowBalance.authHeader, {
      serviceId: NIN_VALIDATION,
      ids: "12345000001, 12345000002",
      key: uniqueKey("val-insufficient"),
    });
    expect(insufficient.status).toBe(402);
    expect(insufficient.body.error.code).toBe("INSUFFICIENT_BALANCE");
    expect(await getWalletKobo(ctx, lowBalance.user._id)).toBe(1500 * 100);
    expect(
      await ctx.db
        .collection("service_requests")
        .countDocuments({ userId: lowBalance.user._id }),
    ).toBe(0);
    expect(
      await ctx.db
        .collection("transactions")
        .countDocuments({ userId: lowBalance.user._id, type: "debit" }),
    ).toBe(0);
  });

  it("completes NIN Validation jobs with a required encrypted DOB, no required file, and masks it in lists and queue", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 5000);
    const rawNin = "23456789012";
    const rawDob = "1990-05-14";
    const submitted = await submitBulk(ctx.request, user.authHeader, {
      serviceId: NIN_VALIDATION,
      ids: rawNin,
      key: uniqueKey("val-complete"),
    });
    expect(submitted.status).toBe(201);
    const jobId = submitted.body.jobs[0].id;

    const claimed = await ctx.request
      .post(`/api/staff/queue/${jobId}/claim`)
      .set(staff.authHeader)
      .send({});
    expect(claimed.status).toBe(200);

    // DOB is required for validation bulk completion.
    const missingDob = await completeBulk(ctx, staff, jobId, {
      result: {
        title: "NIN Validation completed",
        message: "Validated at NIMC.",
      },
    });
    expect(missingDob.status).toBe(422);
    expect(missingDob.body.error.code).toBe("VALIDATION_ERROR");
    expect(missingDob.body.error.details.fields.dateOfBirth).toBeTruthy();
    const afterMissingDob = await ctx.db
      .collection("service_requests")
      .findOne({ _id: toObjectId(jobId) });
    expect(afterMissingDob.status).toBe("processing");

    // Validation files are optional; no slip is required.
    const completed = await completeBulk(ctx, staff, jobId, {
      result: {
        title: "NIN Validation completed",
        message: "Validated at NIMC.",
      },
      dateOfBirth: rawDob,
    });
    expect(completed.status).toBe(200);
    expect(completed.body.request.status).toBe("completed");
    expect(completed.body.request.isBulkJob).toBe(true);
    expect(completed.body.request.result.dateOfBirth).toMatch(/\*/);
    expect(completed.body.request.result.dateOfBirth).not.toBe(rawDob);
    expect(completed.body.request.hasSlip).toBe(false);
    expect(completed.body.request.slipAvailable).toBe(false);
    const completedText = JSON.stringify(completed.body);
    expect(completedText).not.toContain(rawDob);
    expect(completedText).not.toContain(rawNin);

    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ _id: toObjectId(jobId) });
    expect(stored.result.dateOfBirth.encrypted).toBe(true);
    expect(JSON.stringify(stored.result)).not.toContain(rawDob);
    expect(stored.fileReference || null).toBeNull();

    const list = await ctx.request
      .get("/api/bulk-jobs")
      .set(user.authHeader)
      .query({ serviceId: NIN_VALIDATION });
    expect(list.status).toBe(200);
    const listed = list.body.jobs.find((job) => job.id === jobId);
    expect(listed.status).toBe("completed");
    expect(listed.inputMasked).toMatch(/\*/);
    expect(listed.result.dateOfBirth).toMatch(/\*/);
    expect(list.body.stats).toMatchObject({
      total: 1,
      successful: 1,
      completed: 1,
      failed: 0,
      successRate: 100,
    });
    expect(list.body.stats.lastValidationAt).toBeTruthy();
    expect(JSON.stringify(list.body)).not.toContain(rawNin);
    expect(JSON.stringify(list.body)).not.toContain(rawDob);

    const queue = await ctx.request
      .get("/api/staff/queue")
      .set(staff.authHeader)
      .query({ service: NIN_VALIDATION, status: "completed", limit: 100 });
    expect(queue.status).toBe(200);
    const queueText = JSON.stringify(queue.body);
    expect(queueText).not.toContain(rawNin);
    expect(queueText).not.toContain(rawDob);

    // Admin filters by service and copies the encrypted NIN input with an audit.
    const adminList = await ctx.request
      .get("/api/admin/bulk-jobs")
      .set(admin.authHeader)
      .query({ service: NIN_VALIDATION });
    expect(adminList.status).toBe(200);
    expect(adminList.body.jobs.some((job) => job.id === jobId)).toBe(true);
    expect(
      adminList.body.jobs.every((job) => job.serviceId === NIN_VALIDATION),
    ).toBe(true);
    const adminText = JSON.stringify(adminList.body);
    expect(adminText).not.toContain(rawNin);
    expect(adminText).not.toContain(rawDob);

    const copied = await ctx.request
      .post(`/api/admin/bulk-jobs/${jobId}/copy-tracking-id`)
      .set(admin.authHeader);
    expect(copied.status).toBe(200);
    expect(copied.body.inputKey).toBe("nin");
    expect(copied.body.input).toBe(rawNin);
    expect(copied.body.trackingId).toBeUndefined();
    const audits = await ctx.db
      .collection("audit_logs")
      .find({ action: "admin.bulk_job.tracking_id_copied" })
      .toArray();
    expect(JSON.stringify(audits)).not.toContain(rawNin);
    expect(
      audits.some(
        (audit) =>
          audit.resourceId?.toString() === jobId &&
          audit.metadata?.inputKey === "nin",
      ),
    ).toBe(true);

    const copyResult = await ctx.request
      .post(`/api/admin/bulk-jobs/${jobId}/copy-result`)
      .set(admin.authHeader);
    expect(copyResult.status).toBe(400);
    expect(copyResult.body.error.code).toBe("COPY_SUCCESSFUL_NOT_SUPPORTED");
  });

  it("submits Mod Validation NINs in bulk, completes with DOB/message and an optional encrypted file, and refunds a rejection exactly once", async () => {
    const owner = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, owner.user._id, 10000);
    const rawDob = "1985-11-02";
    const rawFirst = "45678901234";
    const rawSecond = "56789012345";

    const invalid = await submitBulk(ctx.request, owner.authHeader, {
      serviceId: MOD_VALIDATION,
      ids: `${rawFirst}, 12345, 4567890123A`,
      key: uniqueKey("mod-invalid"),
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    expect(invalid.body.error.details.invalidCount).toBe(2);

    const key = uniqueKey("mod-valid");
    const submitted = await submitBulk(ctx.request, owner.authHeader, {
      serviceId: MOD_VALIDATION,
      ids: ` ${rawFirst}, ${rawFirst}\n${rawSecond}\t${rawFirst} `,
      key,
    });
    expect(submitted.status).toBe(201);
    expect(submitted.body.count).toBe(2);
    expect(submitted.body.unitPrice).toBe(1500);
    expect(submitted.body.total).toBe(3000);
    expect(submitted.body.serviceId).toBe(MOD_VALIDATION);
    expect(submitted.body.jobs).toHaveLength(2);
    const submittedText = JSON.stringify(submitted.body);
    expect(submittedText).not.toContain(rawFirst);
    expect(submittedText).not.toContain(rawSecond);
    for (const job of submitted.body.jobs) {
      expect(job.status).toBe("pending");
      expect(job.inputKey).toBe("nin");
      expect(job.inputMasked).toMatch(/\*/);
      expect(job.ninMasked).toBe(job.inputMasked);
      expect(job.maskedInputs.nin).toBe(job.inputMasked);
    }
    expect(await getWalletKobo(ctx, owner.user._id)).toBe((10000 - 3000) * 100);
    const debits = await ctx.db
      .collection("transactions")
      .find({ userId: owner.user._id, type: "debit", reason: "service_purchase" })
      .toArray();
    expect(debits).toHaveLength(2);
    expect(debits.every((debit) => debit.amountKobo === 1500 * 100)).toBe(true);
    const storedJobs = await ctx.db
      .collection("service_requests")
      .find({ userId: owner.user._id, requestType: "bulk_job" })
      .toArray();
    for (const doc of storedJobs) {
      expect(doc.maskedInputs.nin.encrypted).toBe(true);
      expect(typeof doc.maskedInputs.nin.data).toBe("string");
    }
    expect(JSON.stringify(storedJobs)).not.toContain(rawFirst);
    expect(JSON.stringify(storedJobs)).not.toContain(rawSecond);

    // Idempotent replay never charges or creates duplicate Mod Validation jobs.
    const replay = await submitBulk(ctx.request, owner.authHeader, {
      serviceId: MOD_VALIDATION,
      ids: "33333333333, 44444444444",
      key,
    });
    expect(replay.status).toBe(200);
    expect(replay.body.idempotentReplay).toBe(true);
    expect(replay.body.jobs).toHaveLength(2);
    expect(await getWalletKobo(ctx, owner.user._id)).toBe((10000 - 3000) * 100);

    const [firstJob, secondJob] = submitted.body.jobs;
    const claimed = await ctx.request
      .post(`/api/staff/queue/${firstJob.id}/claim`)
      .set(staff.authHeader)
      .send({});
    expect(claimed.status).toBe(200);
    expect(claimed.body.request.inputKey).toBe("nin");
    expect(JSON.stringify(claimed.body)).not.toContain(rawFirst);

    const completed = await completeBulk(ctx, staff, firstJob.id, {
      result: {
        title: "Mod Validation completed",
        message: "Modification record validated.",
      },
      dateOfBirth: rawDob,
      file: "png",
    });
    uploadedJobIds.push(firstJob.id);
    expect(completed.status).toBe(200);
    expect(completed.body.request.status).toBe("completed");
    expect(completed.body.request.isBulkJob).toBe(true);
    expect(completed.body.request.result.dateOfBirth).toMatch(/\*/);
    expect(completed.body.request.result.dateOfBirth).not.toBe(rawDob);
    expect(completed.body.request.result.message).toBe(
      "Modification record validated.",
    );
    expect(completed.body.request.hasSlip).toBe(true);
    const completedText = JSON.stringify(completed.body);
    expect(completedText).not.toContain(rawDob);
    expect(completedText).not.toContain(rawFirst);
    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ _id: toObjectId(firstJob.id) });
    expect(stored.result.dateOfBirth.encrypted).toBe(true);
    expect(JSON.stringify(stored.result)).not.toContain(rawDob);
    expect(stored.fileReference).toMatch(/\/api\/downloads\/.+\.png$/);

    const list = await ctx.request
      .get("/api/bulk-jobs")
      .set(owner.authHeader)
      .query({ serviceId: MOD_VALIDATION });
    expect(list.status).toBe(200);
    expect(list.body.jobs).toHaveLength(2);
    expect(list.body.stats).toMatchObject({
      total: 2,
      successful: 1,
      completed: 1,
      failed: 0,
      successRate: 50,
    });
    const listed = list.body.jobs.find((job) => job.id === firstJob.id);
    expect(listed.result.dateOfBirth).toMatch(/\*/);
    expect(listed.inputMasked).toMatch(/\*/);
    expect(JSON.stringify(list.body)).not.toContain(rawFirst);
    expect(JSON.stringify(list.body)).not.toContain(rawSecond);
    expect(JSON.stringify(list.body)).not.toContain(rawDob);

    const statusLookup = await ctx.request
      .post("/api/bulk-jobs/check-status")
      .set(owner.authHeader)
      .send({ serviceId: MOD_VALIDATION, input: rawSecond });
    expect(statusLookup.status).toBe(200);
    expect(statusLookup.body.job.id).toBe(secondJob.id);
    expect(JSON.stringify(statusLookup.body)).not.toContain(rawSecond);

    const queue = await ctx.request
      .get("/api/staff/queue")
      .set(staff.authHeader)
      .query({ service: MOD_VALIDATION, status: "completed", limit: 100 });
    expect(queue.status).toBe(200);
    const queueText = JSON.stringify(queue.body);
    expect(queueText).not.toContain(rawFirst);
    expect(queueText).not.toContain(rawSecond);
    expect(queueText).not.toContain(rawDob);

    const adminList = await ctx.request
      .get("/api/admin/bulk-jobs")
      .set(admin.authHeader)
      .query({ service: MOD_VALIDATION });
    expect(adminList.status).toBe(200);
    expect(adminList.body.jobs.some((job) => job.id === firstJob.id)).toBe(true);
    expect(
      adminList.body.jobs.every((job) => job.serviceId === MOD_VALIDATION),
    ).toBe(true);
    const adminText = JSON.stringify(adminList.body);
    expect(adminText).not.toContain(rawFirst);
    expect(adminText).not.toContain(rawSecond);
    expect(adminText).not.toContain(rawDob);

    const copied = await ctx.request
      .post(`/api/admin/bulk-jobs/${firstJob.id}/copy-tracking-id`)
      .set(admin.authHeader);
    expect(copied.status).toBe(200);
    expect(copied.body.inputKey).toBe("nin");
    expect(copied.body.input).toBe(rawFirst);

    // Rejecting the claimed second job refunds exactly once, even on a repeated call.
    const claimedSecond = await ctx.request
      .post(`/api/staff/queue/${secondJob.id}/claim`)
      .set(staff.authHeader)
      .send({});
    expect(claimedSecond.status).toBe(200);
    const rejected = await ctx.request
      .post(`/api/staff/queue/${secondJob.id}/reject`)
      .set(staff.authHeader)
      .send({ reason: "Modification record not found at NIMC." });
    expect(rejected.status).toBe(200);
    expect(rejected.body.request.status).toBe("rejected");
    const rejectAgain = await ctx.request
      .post(`/api/staff/queue/${secondJob.id}/reject`)
      .set(staff.authHeader)
      .send({ reason: "Duplicate rejection." });
    expect(rejectAgain.status).toBeGreaterThanOrEqual(400);
    expect(await getWalletKobo(ctx, owner.user._id)).toBe(
      (10000 - 3000 + 1500) * 100,
    );
    const refunds = await ctx.db
      .collection("transactions")
      .find({
        userId: owner.user._id,
        type: "credit",
        reason: "refund",
      })
      .toArray();
    expect(refunds).toHaveLength(1);
    expect(refunds[0].amountKobo).toBe(1500 * 100);
    expect(refunds[0].idempotencyKey).toBe(`refund:${secondJob.id}`);
  });

  it("completes IPE Clearance jobs with an encrypted old tracking ID and NIN, and copies only the owner's successful rows", async () => {
    const owner = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const other = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, owner.user._id, 10000);

    const invalid = await submitBulk(ctx.request, owner.authHeader, {
      serviceId: IPE,
      ids: "SHORT, IPE1234567890AB1, IPE1234567890!B",
      key: uniqueKey("ipe-invalid"),
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body.error.details.invalidCount).toBe(3);

    const [firstInput, secondInput] = ["IPE1234567890AB", "IPE0987654321XY"];
    const submitted = await submitBulk(ctx.request, owner.authHeader, {
      serviceId: IPE,
      ids: `${firstInput}, ${firstInput}\n${secondInput}, ${firstInput}`,
      key: uniqueKey("ipe-valid"),
    });
    expect(submitted.status).toBe(201);
    expect(submitted.body.count).toBe(2);
    expect(submitted.body.unitPrice).toBe(3000);
    expect(submitted.body.total).toBe(6000);
    expect(submitted.body.serviceId).toBe(IPE);
    const submittedText = JSON.stringify(submitted.body);
    expect(submittedText).not.toContain(firstInput);
    expect(submittedText).not.toContain(secondInput);
    for (const job of submitted.body.jobs) {
      expect(job.inputKey).toBe("input");
      expect(job.inputMasked).toMatch(/\*/);
      expect(job.maskedInputs.input).toBe(job.inputMasked);
      expect(job.trackingIdMasked).toBeUndefined();
    }

    const [firstJob, secondJob] = submitted.body.jobs;
    for (const jobId of [firstJob.id, secondJob.id]) {
      const claimed = await ctx.request
        .post(`/api/staff/queue/${jobId}/claim`)
        .set(staff.authHeader)
        .send({});
      expect(claimed.status).toBe(200);
      expect(claimed.body.request.inputKey).toBe("input");
      expect(JSON.stringify(claimed.body)).not.toContain(firstInput);
    }

    const rawOldTrackingId = "OLD-TRK-123456";
    const rawResultNin = "34567890123";
    const completed = await completeWithSlip(ctx, staff, firstJob.id, {
      result: {
        title: "IPE Clearance completed",
        message: "IPE clearance issued.",
      },
      oldTrackingId: rawOldTrackingId,
      nin: rawResultNin,
    });
    uploadedJobIds.push(firstJob.id);
    expect(completed.status).toBe(200);
    expect(completed.body.request.status).toBe("completed");
    expect(completed.body.request.isBulkJob).toBe(true);
    expect(completed.body.request.result.oldTrackingId).toMatch(/\*/);
    expect(completed.body.request.result.nin).toMatch(/\*/);
    const completedText = JSON.stringify(completed.body);
    expect(completedText).not.toContain(rawOldTrackingId);
    expect(completedText).not.toContain(rawResultNin);
    expect(completedText).not.toContain(firstInput);

    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ _id: toObjectId(firstJob.id) });
    expect(stored.result.oldTrackingId.encrypted).toBe(true);
    expect(stored.result.nin.encrypted).toBe(true);
    expect(JSON.stringify(stored.result)).not.toContain(rawOldTrackingId);
    expect(JSON.stringify(stored.result)).not.toContain(rawResultNin);

    // Lists and status checks stay masked.
    const list = await ctx.request
      .get("/api/bulk-jobs")
      .set(owner.authHeader)
      .query({ serviceId: IPE });
    expect(list.status).toBe(200);
    expect(list.body.jobs).toHaveLength(2);
    expect(JSON.stringify(list.body)).not.toContain(firstInput);
    expect(JSON.stringify(list.body)).not.toContain(rawOldTrackingId);
    expect(JSON.stringify(list.body)).not.toContain(rawResultNin);

    // Pending second job cannot be rejected twice; reject refunds exactly once.
    const rejected = await ctx.request
      .post(`/api/staff/queue/${secondJob.id}/reject`)
      .set(staff.authHeader)
      .send({ reason: "IPE record could not be cleared." });
    expect(rejected.status).toBe(200);
    expect(rejected.body.request.status).toBe("rejected");
    const rejectAgain = await ctx.request
      .post(`/api/staff/queue/${secondJob.id}/reject`)
      .set(staff.authHeader)
      .send({ reason: "Duplicate rejection." });
    expect(rejectAgain.status).toBeGreaterThanOrEqual(400);
    expect(await getWalletKobo(ctx, owner.user._id)).toBe(
      (10000 - 6000 + 3000) * 100,
    );

    // User copy-successful returns raw values for the owner's completed IPE rows only.
    const copy = await ctx.request
      .post("/api/bulk-jobs/copy-successful")
      .set(owner.authHeader)
      .send({ serviceId: IPE });
    expect(copy.status).toBe(200);
    expect(copy.body.count).toBe(1);
    expect(copy.body.text).toBe(
      [firstInput, rawOldTrackingId, rawResultNin].join("\t"),
    );
    expect(copy.body.text).not.toContain(secondInput);

    const audits = await ctx.db
      .collection("audit_logs")
      .find({ action: "bulk_job.copy_successful" })
      .toArray();
    const copyAudit = audits.find(
      (audit) =>
        audit.actorId?.toString() === owner.user._id.toString() &&
        audit.metadata?.serviceId === IPE,
    );
    expect(copyAudit).toBeTruthy();
    expect(copyAudit.metadata).toMatchObject({ serviceId: IPE, count: 1 });
    expect(JSON.stringify(audits)).not.toContain(firstInput);
    expect(JSON.stringify(audits)).not.toContain(rawOldTrackingId);
    expect(JSON.stringify(audits)).not.toContain(rawResultNin);

    const otherCopy = await ctx.request
      .post("/api/bulk-jobs/copy-successful")
      .set(other.authHeader)
      .send({ serviceId: IPE });
    expect(otherCopy.status).toBe(200);
    expect(otherCopy.body).toEqual({ success: true, count: 0, text: "" });

    const unauthCopy = await ctx.request
      .post("/api/bulk-jobs/copy-successful")
      .send({ serviceId: IPE });
    expect(unauthCopy.status).toBe(401);

    // Admin can copy a single IPE successful result, audited and raw in response only.
    const adminCopy = await ctx.request
      .post(`/api/admin/bulk-jobs/${firstJob.id}/copy-result`)
      .set(admin.authHeader);
    expect(adminCopy.status).toBe(200);
    expect(adminCopy.body).toMatchObject({
      input: firstInput,
      oldTrackingId: rawOldTrackingId,
      nin: rawResultNin,
    });
    expect(adminCopy.body.text).toBe(
      [firstInput, rawOldTrackingId, rawResultNin].join("\t"),
    );
    const resultAudits = await ctx.db
      .collection("audit_logs")
      .find({ action: "admin.bulk_job.result_copied" })
      .toArray();
    expect(resultAudits).toHaveLength(1);
    expect(JSON.stringify(resultAudits)).not.toContain(firstInput);
    expect(JSON.stringify(resultAudits)).not.toContain(rawOldTrackingId);
    expect(JSON.stringify(resultAudits)).not.toContain(rawResultNin);
    const userCopyResult = await ctx.request
      .post(`/api/admin/bulk-jobs/${firstJob.id}/copy-result`)
      .set(owner.authHeader);
    expect(userCopyResult.status).toBe(403);
  });
});
