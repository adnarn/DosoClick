import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { ObjectId } from "mongodb";

import {
  createAndLogin,
  createTestContext,
  fundWalletDirect,
} from "./helpers.js";
import {
  ensureDefaultFormsSeeded,
  validateFormSubmission,
} from "../src/services/forms.js";
import {
  FORM_UPLOAD_DIR,
  deleteExpiredFormUploads,
} from "../src/services/formUploads.js";
import { redactExpiredSensitiveInputs } from "../src/services/serviceRequests.js";

const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("test-png-content"),
]);

const PDF_BYTES = Buffer.from("%PDF-1.4\n% test medical report\n%%EOF\n");

const NON_FILE_FIELDS = [
  {
    key: "nin",
    label: "NIN",
    type: "text",
    required: true,
    sensitive: true,
    options: [],
    helpText: "",
  },
  {
    key: "fullName",
    label: "Full name",
    type: "text",
    required: true,
    sensitive: false,
    options: [],
    helpText: "",
  },
  {
    key: "email",
    label: "Email",
    type: "email",
    required: true,
    sensitive: false,
    options: [],
    helpText: "",
  },
  {
    key: "phone",
    label: "Phone",
    type: "phone",
    required: true,
    sensitive: false,
    options: [],
    helpText: "",
  },
  {
    key: "state",
    label: "State",
    type: "select",
    required: true,
    sensitive: false,
    options: ["Lagos", "Abuja"],
    helpText: "",
  },
  {
    key: "consent",
    label: "Consent",
    type: "checkbox",
    required: true,
    sensitive: false,
    options: [],
    helpText: "",
  },
];

const FILE_FIELDS = [
  ...NON_FILE_FIELDS,
  {
    key: "passport",
    label: "Passport photograph",
    type: "file",
    required: true,
    sensitive: false,
    options: [],
    helpText: "",
  },
  {
    key: "medical",
    label: "Medical report",
    type: "file",
    required: false,
    sensitive: true,
    options: [],
    helpText: "",
  },
];

const makeForm = ({ fields = NON_FILE_FIELDS, ...overrides } = {}) => ({
  _id: new ObjectId(),
  slug: `test-form-${randomUUID().slice(0, 8)}`,
  title: "Test Programme",
  description: "Programme application",
  instructions: "Fill in every required field.",
  price: 2500,
  currency: "NGN",
  status: "open",
  version: 4,
  fields,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

const validValues = {
  nin: "12345678901",
  fullName: "Ada Lovelace",
  email: "ada@example.com",
  phone: "08012345678",
  state: "Lagos",
  consent: true,
};

const insertForm = async (ctx, form = makeForm()) => {
  await ctx.db.collection("forms").insertOne(form);
  return form;
};

const submitJson = (ctx, user, form, values, key = randomUUID()) =>
  ctx.request
    .post(`/api/forms/${form.slug}/submissions`)
    .set(user.authHeader)
    .set("Idempotency-Key", key)
    .send({ inputs: values });

const submitWithFile = (
  ctx,
  user,
  form,
  values,
  { fieldName = "passport", bytes = PNG_BYTES, filename = "passport.png", contentType = "image/png", key = randomUUID(), extra } = {},
) => {
  let request = ctx.request
    .post(`/api/forms/${form.slug}/submissions`)
    .set(user.authHeader)
    .set("Idempotency-Key", key)
    .field("inputs", JSON.stringify(values));
  if (extra) {
    request = request
      .attach(extra.fieldName, extra.bytes, {
        filename: extra.filename,
        contentType: extra.contentType,
      });
  }
  if (fieldName) {
    request = request.attach(fieldName, bytes, { filename, contentType });
  }
  return request;
};

const walletBalance = async (ctx, user) => {
  const response = await ctx.request.get("/api/wallet").set(user.authHeader);
  return Number(response.body.balance);
};

const listUploadDir = async () => {
  try {
    return await fs.readdir(FORM_UPLOAD_DIR);
  } catch {
    return [];
  }
};

let ctx;

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await fs.rm(FORM_UPLOAD_DIR, { recursive: true, force: true });
  await ctx.cleanup();
}, 60000);

describe("programme forms", () => {
  it("seeds the NYSC draft form with required fields and biometric instructions", async () => {
    await ensureDefaultFormsSeeded(ctx.db);
    await ensureDefaultFormsSeeded(ctx.db);

    const docs = await ctx.db
      .collection("forms")
      .find({ slug: "nysc-registration-assistance" })
      .toArray();
    expect(docs).toHaveLength(1);
    expect(docs[0].status).toBe("draft");

    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const response = await ctx.request
      .get("/api/forms/nysc-registration-assistance")
      .set(user.authHeader);
    expect(response.status).toBe(200);
    expect(response.body.form.status).toBe("draft");
    expect(response.body.form.acceptingSubmissions).toBe(false);
    expect(response.body.form.instructions).toMatch(
      /in person for biometric capture/i,
    );

    const fields = Object.fromEntries(
      response.body.form.fields.map((entry) => [entry.key, entry]),
    );
    expect(fields.nin).toMatchObject({ required: true, sensitive: true });
    expect(fields.passportPhoto).toMatchObject({ type: "file", required: true });
    expect(fields.marriageCertificate).toMatchObject({
      type: "file",
      required: false,
    });
    expect(fields.medicalReport).toMatchObject({
      type: "file",
      required: false,
      sensitive: true,
    });
    expect(fields.consent).toMatchObject({
      type: "checkbox",
      required: true,
    });
    expect(Object.keys(fields)).toEqual(
      expect.arrayContaining([
        "fullName",
        "dateOfBirth",
        "jambRegNumber",
        "matricNumber",
        "institution",
        "course",
        "qualification",
        "graduationDate",
        "email",
        "phone",
        "stateOfOrigin",
        "maritalStatus",
        "passportPhoto",
        "marriageCertificate",
        "medicalReport",
        "consent",
      ]),
    );

    const list = await ctx.request
      .get("/api/forms")
      .set(user.authHeader);
    expect(list.status).toBe(200);
    expect(
      list.body.forms.some(
        (form) => form.slug === "nysc-registration-assistance",
      ),
    ).toBe(true);

    const draftSubmit = await submitJson(
      ctx,
      user,
      docs[0],
      validValues,
    );
    expect(draftSubmit.status).toBe(403);
    expect(draftSubmit.body.error.code).toBe("FORM_NOT_OPEN");
    expect(
      await ctx.db.collection("service_requests").countDocuments({
        userId: new ObjectId(user.user.id),
      }),
    ).toBe(0);
  });

  it("validates submissions, rejects unknown fields, and charges the server price", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 10000);
    const form = await insertForm(ctx);

    const invalid = await submitJson(ctx, user, form, {
      nin: "123",
      fullName: "Ada Lovelace",
      email: "not-an-email",
      phone: "123",
      state: "Unknown",
      consent: false,
      injectedField: "do-not-allow",
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    expect(invalid.body.error.details.fields).toMatchObject({
      nin: expect.stringContaining("NIN"),
      email: expect.stringContaining("email"),
      phone: expect.stringContaining("phone"),
      state: expect.stringContaining("Select"),
      consent: expect.stringContaining("checked"),
      injectedField: expect.stringContaining("Unknown field"),
    });

    expect(await walletBalance(ctx, user)).toBe(10000);
    expect(
      await ctx.db.collection("service_requests").countDocuments({
        userId: new ObjectId(user.user.id),
      }),
    ).toBe(0);

    const sentinel = "raw-nin-sentinel-12345678901";
    const unknownOnly = await submitJson(ctx, user, form, {
      ...validValues,
      nin: "12345678901",
      extra: sentinel,
    });
    expect(unknownOnly.status).toBe(422);
    expect(unknownOnly.body.error.details.fields.extra).toContain(
      "Unknown field",
    );
    expect(JSON.stringify(unknownOnly.body)).not.toContain(sentinel);

    const key = `form-key-${randomUUID()}`;
    const submitted = await ctx.request
      .post(`/api/forms/${form.slug}/submissions`)
      .set(user.authHeader)
      .set("Idempotency-Key", key)
      .send({
        inputs: validValues,
        price: 1,
        amount: 1,
      });
    expect(submitted.status).toBe(200);
    expect(submitted.body.status).toBe("pending");
    expect(submitted.body.amount).toBe(2500);
    expect(submitted.body.formVersion).toBe(4);
    expect(submitted.body.maskedInputs.nin).toBe("12*******01");
    expect(JSON.stringify(submitted.body)).not.toContain("12345678901");

    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(submitted.body.requestId) });
    expect(stored.amount).toBe(2500);
    expect(stored.formVersion).toBe(4);
    expect(stored.formSlug).toBe(form.slug);
    expect(stored.maskedInputs.nin.encrypted).toBe(true);
    expect(stored.maskedInputs.nin.data).toBeTruthy();
    expect(JSON.stringify(stored)).not.toContain("12345678901");

    expect(await walletBalance(ctx, user)).toBe(7500);

    const replay = await ctx.request
      .post(`/api/forms/${form.slug}/submissions`)
      .set(user.authHeader)
      .set("Idempotency-Key", key)
      .send({ inputs: validValues });
    expect(replay.status).toBe(200);
    expect(replay.body.idempotentReplay).toBe(true);
    expect(replay.body.requestId).toBe(submitted.body.requestId);
    expect(await walletBalance(ctx, user)).toBe(7500);

    const list = await ctx.request
      .get(`/api/forms/${form.slug}/submissions`)
      .set(user.authHeader);
    expect(list.status).toBe(200);
    expect(list.body.submissions).toHaveLength(1);
    expect(list.body.submissions[0].maskedInputs.nin).toBe("12*******01");
    expect(JSON.stringify(list.body)).not.toContain("12345678901");

    const receipt = await ctx.request
      .get(`/api/requests/${submitted.body.requestId}/receipt`)
      .set(user.authHeader);
    expect(receipt.status).toBe(200);
    const receiptText = Buffer.isBuffer(receipt.body)
      ? receipt.body.toString("utf8")
      : String(receipt.body);
    expect(receiptText).toContain("12*******01");
    expect(receiptText).not.toContain("12345678901");

    const unitValidation = validateFormSubmission({
      form,
      values: validValues,
      files: [],
    });
    expect(unitValidation.hasErrors).toBe(false);
  });

  it("checks file signatures, extensions and 5 MB limits and stores random private names", async () => {
    const user = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, user.user._id, 10000);
    const form = await insertForm(
      ctx,
      makeForm({ fields: FILE_FIELDS, price: 3000, version: 2 }),
    );

    const beforeFiles = await listUploadDir();

    const badSignature = await submitWithFile(
      ctx,
      user,
      form,
      validValues,
      { bytes: Buffer.from("not a real png"), filename: "passport.png" },
    );
    expect(badSignature.status).toBe(422);
    expect(badSignature.body.error.details.fields.passport).toMatch(
      /valid PDF, JPG, or PNG/,
    );

    const badExtension = await submitWithFile(
      ctx,
      user,
      form,
      validValues,
      {
        bytes: PNG_BYTES,
        filename: "passport.exe",
        contentType: "application/octet-stream",
      },
    );
    expect(badExtension.status).toBe(422);
    expect(badExtension.body.error.details.fields.passport).toMatch(
      /Only PDF, JPG, and PNG/,
    );

    const tooLarge = await submitWithFile(ctx, user, form, validValues, {
      bytes: Buffer.alloc(5 * 1024 * 1024 + 1),
      filename: "passport.png",
      contentType: "image/png",
    });
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body.error.code).toBe("FILE_TOO_LARGE");

    const unknownFile = await submitWithFile(ctx, user, form, validValues, {
      filename: "passport.png",
      extra: {
        fieldName: "unexpected",
        bytes: PNG_BYTES,
        filename: "extra.png",
        contentType: "image/png",
      },
    });
    expect(unknownFile.status).toBe(422);
    expect(unknownFile.body.error.details.fields.unexpected).toContain(
      "Unknown field",
    );

    expect(await walletBalance(ctx, user)).toBe(10000);
    expect(
      await ctx.db.collection("service_requests").countDocuments({
        userId: new ObjectId(user.user.id),
      }),
    ).toBe(0);
    expect(await listUploadDir()).toEqual(beforeFiles);

    const valid = await submitWithFile(ctx, user, form, validValues, {
      key: `file-submit-${randomUUID()}`,
      extra: {
        fieldName: "medical",
        bytes: PDF_BYTES,
        filename: "medical-report.pdf",
        contentType: "application/pdf",
      },
    });
    expect(valid.status).toBe(200);
    expect(valid.body.amount).toBe(3000);
    expect(valid.body.maskedInputs.passport).toBe("[file uploaded]");
    expect(valid.body.maskedInputs.medical).toBe("[REDACTED]");
    expect(JSON.stringify(valid.body)).not.toContain("12345678901");
    expect(valid.body.uploads).toHaveLength(2);
    expect(
      valid.body.uploads.every((upload) =>
        /^\/api\/forms\/uploads\/[a-f0-9]{24}$/.test(upload.downloadUrl),
      ),
    ).toBe(true);

    expect(await walletBalance(ctx, user)).toBe(7000);

    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(valid.body.requestId) });
    expect(stored.formVersion).toBe(2);
    expect(stored.formUploads).toHaveLength(2);
    const passportUpload = stored.formUploads.find(
      (entry) => entry.fieldKey === "passport",
    );
    const medicalUpload = stored.formUploads.find(
      (entry) => entry.fieldKey === "medical",
    );
    expect(passportUpload.storedName).toMatch(
      /^[a-f0-9-]{36}\.png$/i,
    );
    expect(passportUpload.storedName).not.toBe("passport.png");
    expect(passportUpload.originalName).toBeUndefined();
    expect(passportUpload.sha256).toHaveLength(64);
    expect(medicalUpload.storedName).toMatch(/^[a-f0-9-]{36}\.pdf$/i);
    expect(medicalUpload.sensitive).toBe(true);
    expect(JSON.stringify(stored)).not.toContain("12345678901");
    expect(JSON.stringify(stored)).not.toContain("medical-report.pdf");
    expect(JSON.stringify(stored)).not.toContain("passport.png");

    const files = await listUploadDir();
    expect(files).toContain(passportUpload.storedName);
    expect(files).toContain(medicalUpload.storedName);
    expect(files).not.toContain("passport.png");
  });

  it("allows only the owner, assigned staff, or admin to read uploads and audits access", async () => {
    const owner = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    const otherUser = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
    });
    const staff = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
      role: "staff",
    });
    const otherStaff = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
      role: "staff",
    });
    const admin = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
      role: "admin",
    });
    await fundWalletDirect(ctx, owner.user._id, 5000);

    const form = await insertForm(ctx, makeForm({ fields: FILE_FIELDS }));
    const ninValue = "98765432109";
    const submitted = await submitWithFile(
      ctx,
      owner,
      form,
      { ...validValues, nin: ninValue },
    );
    expect(submitted.status).toBe(200);
    const requestId = submitted.body.requestId;
    const upload = submitted.body.uploads.find(
      (entry) => entry.fieldKey === "passport",
    );

    const ownerDownload = await ctx.request
      .get(upload.downloadUrl)
      .set(owner.authHeader);
    expect(ownerDownload.status).toBe(200);
    expect(ownerDownload.headers["content-type"]).toMatch(/image\/png/);
    expect(Buffer.from(ownerDownload.body).equals(PNG_BYTES)).toBe(true);

    const otherDownload = await ctx.request
      .get(upload.downloadUrl)
      .set(otherUser.authHeader);
    expect(otherDownload.status).toBe(403);

    const unassignedStaffDownload = await ctx.request
      .get(upload.downloadUrl)
      .set(staff.authHeader);
    expect(unassignedStaffDownload.status).toBe(403);

    const unassignedInputs = await ctx.request
      .get(`/api/staff/queue/${requestId}/inputs`)
      .set(staff.authHeader);
    expect(unassignedInputs.status).toBe(403);

    const claimed = await ctx.request
      .post(`/api/staff/queue/${requestId}/claim`)
      .set(staff.authHeader)
      .send({});
    expect(claimed.status).toBe(200);
    expect(claimed.body.request.uploads).toHaveLength(1);

    const assignedStaffDownload = await ctx.request
      .get(upload.downloadUrl)
      .set(staff.authHeader);
    expect(assignedStaffDownload.status).toBe(200);
    expect(Buffer.from(assignedStaffDownload.body).equals(PNG_BYTES)).toBe(true);

    const otherStaffDownload = await ctx.request
      .get(upload.downloadUrl)
      .set(otherStaff.authHeader);
    expect(otherStaffDownload.status).toBe(403);

    const adminDownload = await ctx.request
      .get(upload.downloadUrl)
      .set(admin.authHeader);
    expect(adminDownload.status).toBe(200);

    const assignedInputs = await ctx.request
      .get(`/api/staff/queue/${requestId}/inputs`)
      .set(staff.authHeader);
    expect(assignedInputs.status).toBe(200);
    expect(assignedInputs.body.inputs.nin).toBe(ninValue);
    expect(assignedInputs.body.form.uploads).toHaveLength(1);

    const auditEntries = await ctx.db
      .collection("audit_logs")
      .find({ action: "form.upload_downloaded" })
      .toArray();
    expect(
      auditEntries.filter(
        (entry) => entry.actorId?.toString() === owner.user.id,
      ),
    ).not.toHaveLength(0);
    expect(
      auditEntries.filter(
        (entry) => entry.actorId?.toString() === staff.user.id,
      ),
    ).not.toHaveLength(0);
    expect(
      auditEntries.filter(
        (entry) => entry.actorId?.toString() === admin.user.id,
      ),
    ).not.toHaveLength(0);

    const deniedEntries = await ctx.db
      .collection("audit_logs")
      .find({ action: "form.upload_access_denied" })
      .toArray();
    expect(
      deniedEntries.some(
        (entry) => entry.actorId?.toString() === otherUser.user.id,
      ),
    ).toBe(true);
    expect(
      deniedEntries.some((entry) => entry.actorId?.toString() === staff.user.id),
    ).toBe(true);
    expect(
      deniedEntries.some(
        (entry) => entry.actorId?.toString() === otherStaff.user.id,
      ),
    ).toBe(true);

    const decryptionAudit = await ctx.db
      .collection("audit_logs")
      .find({ action: "service.input_decrypted" })
      .toArray();
    expect(
      decryptionAudit.some(
        (entry) => entry.actorId?.toString() === staff.user.id,
      ),
    ).toBe(true);
  });

  it("completes and rejects form requests with exactly one refund", async () => {
    const customer = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
    });
    const staff = await createAndLogin(ctx, ctx.request, {
      emailVerified: true,
      role: "staff",
    });
    await fundWalletDirect(ctx, customer.user._id, 10000);
    const form = await insertForm(ctx);

    const rejectedSubmission = await submitJson(
      ctx,
      customer,
      form,
      validValues,
    );
    expect(rejectedSubmission.status).toBe(200);
    expect(await walletBalance(ctx, customer)).toBe(7500);

    await ctx.request
      .post(`/api/staff/queue/${rejectedSubmission.body.requestId}/claim`)
      .set(staff.authHeader)
      .send({})
      .expect(200);

    const rejected = await ctx.request
      .post(`/api/staff/queue/${rejectedSubmission.body.requestId}/reject`)
      .set(staff.authHeader)
      .send({ reason: "NIN did not match submitted documents." });
    expect(rejected.status).toBe(200);
    expect(rejected.body.request.status).toBe("rejected");
    expect(rejected.body.refundReference).toBeTruthy();
    expect(await walletBalance(ctx, customer)).toBe(10000);

    const rejectAgain = await ctx.request
      .post(`/api/staff/queue/${rejectedSubmission.body.requestId}/reject`)
      .set(staff.authHeader)
      .send({ reason: "Second attempt" });
    expect(rejectAgain.status).toBe(409);
    expect(await walletBalance(ctx, customer)).toBe(10000);

    const refundTransactions = await ctx.db
      .collection("transactions")
      .find({
        serviceRequestId: new ObjectId(rejectedSubmission.body.requestId),
        type: "credit",
        reason: "refund",
      })
      .toArray();
    expect(refundTransactions).toHaveLength(1);

    const completedSubmission = await submitJson(
      ctx,
      customer,
      form,
      validValues,
    );
    expect(completedSubmission.status).toBe(200);
    expect(await walletBalance(ctx, customer)).toBe(7500);

    await ctx.request
      .post(`/api/staff/queue/${completedSubmission.body.requestId}/claim`)
      .set(staff.authHeader)
      .send({})
      .expect(200);

    const completed = await ctx.request
      .post(`/api/staff/queue/${completedSubmission.body.requestId}/complete`)
      .set(staff.authHeader)
      .send({
        result: {
          title: "NYSC assistance completed",
          message: "Your registration was reviewed and completed.",
        },
      });
    expect(completed.status).toBe(200);
    expect(completed.body.request.status).toBe("completed");
    expect(await walletBalance(ctx, customer)).toBe(7500);

    const refundTransactionsCompleted = await ctx.db
      .collection("transactions")
      .find({
        serviceRequestId: new ObjectId(completedSubmission.body.requestId),
        type: "credit",
        reason: "refund",
      })
      .toArray();
    expect(refundTransactionsCompleted).toHaveLength(0);
  });

  it("redacts sensitive values and deletes uploads under retention", async () => {
    const owner = await createAndLogin(ctx, ctx.request, { emailVerified: true });
    await fundWalletDirect(ctx, owner.user._id, 5000);
    const form = await insertForm(ctx, makeForm({ fields: FILE_FIELDS }));

    const submitted = await submitWithFile(ctx, owner, form, validValues, {
      extra: {
        fieldName: "medical",
        bytes: PDF_BYTES,
        filename: "medical.pdf",
        contentType: "application/pdf",
      },
    });
    expect(submitted.status).toBe(200);

    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(submitted.body.requestId) });
    const passportUpload = stored.formUploads.find(
      (entry) => entry.fieldKey === "passport",
    );
    const medicalUpload = stored.formUploads.find(
      (entry) => entry.fieldKey === "medical",
    );
    const passportPath = `${FORM_UPLOAD_DIR}/${passportUpload.storedName}`;
    const medicalPath = `${FORM_UPLOAD_DIR}/${medicalUpload.storedName}`;

    const fourDaysLater = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
    const redactedCount = await redactExpiredSensitiveInputs(ctx.db, {
      retentionDays: 3,
      pinRetentionDays: 90,
      now: fourDaysLater,
    });
    expect(redactedCount).toBeGreaterThanOrEqual(1);

    const deletedAfterFourDays = await deleteExpiredFormUploads(ctx.db, {
      uploadRetentionDays: 30,
      sensitiveRetentionDays: 3,
      now: fourDaysLater,
    });
    expect(deletedAfterFourDays).toBeGreaterThanOrEqual(1);

    const afterSensitiveRetention = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(submitted.body.requestId) });
    expect(afterSensitiveRetention.maskedInputs.nin).toMatchObject({
      encrypted: true,
      redacted: true,
      masked: "[REDACTED]",
    });
    expect(afterSensitiveRetention.maskedInputs.nin.iv).toBeUndefined();
    expect(afterSensitiveRetention.maskedInputs.nin.data).toBeUndefined();
    expect(afterSensitiveRetention.maskedInputs.medical.redacted).toBe(true);

    const medicalAfterRetention = afterSensitiveRetention.formUploads.find(
      (entry) => entry.fieldKey === "medical",
    );
    const passportAfterRetention = afterSensitiveRetention.formUploads.find(
      (entry) => entry.fieldKey === "passport",
    );
    expect(medicalAfterRetention.deletedAt).toBeTruthy();
    expect(passportAfterRetention.deletedAt).toBeNull();
    await expect(fs.access(medicalPath)).rejects.toThrow();
    await expect(fs.access(passportPath)).resolves.toBeUndefined();

    const deletedMedical = await ctx.request
      .get(`/api/forms/uploads/${medicalUpload.id}`)
      .set(owner.authHeader);
    expect(deletedMedical.status).toBe(404);
    expect(deletedMedical.body.error.code).toBe("UPLOAD_DELETED");

    const thirtyOneDaysLater = new Date(
      Date.now() + 31 * 24 * 60 * 60 * 1000,
    );
    const deletedAfterThirtyOneDays = await deleteExpiredFormUploads(ctx.db, {
      uploadRetentionDays: 30,
      sensitiveRetentionDays: 3,
      now: thirtyOneDaysLater,
    });
    expect(deletedAfterThirtyOneDays).toBeGreaterThanOrEqual(1);

    const afterAllRetention = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(submitted.body.requestId) });
    expect(afterAllRetention.maskedInputs.passport.deleted).toBe(true);
    expect(afterAllRetention.maskedInputs.passport.masked).toBe(
      "[FILE DELETED]",
    );
    expect(
      afterAllRetention.formUploads.every((entry) => entry.deletedAt),
    ).toBe(true);
    await expect(fs.access(passportPath)).rejects.toThrow();

    const list = await ctx.request
      .get(`/api/forms/${form.slug}/submissions`)
      .set(owner.authHeader);
    expect(JSON.stringify(list.body)).not.toContain("12345678901");
    expect(JSON.stringify(list.body)).not.toContain("98765432109");
  });
});
