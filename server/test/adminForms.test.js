import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";

import { describe, it, expect, beforeAll, afterAll } from "vitest";

import {
  createAndLogin,
  createTestContext,
  fundWalletDirect,
} from "./helpers.js";
import { FORM_UPLOAD_DIR } from "../src/services/formUploads.js";

const PDF_BYTES = Buffer.from("%PDF-1.4\n% admin form upload\n%%EOF\n");

const createProgrammeForm = (admin, payload) =>
  admin.request
    .post("/api/admin/forms")
    .set(admin.authHeader)
    .send(payload);

const submitForm = (user, slug, inputs, { file = false, key = randomUUID() } = {}) => {
  let request = user.request
    .post(`/api/forms/${slug}/submissions`)
    .set(user.authHeader)
    .set("Idempotency-Key", key);
  if (file) {
    return request
      .field("inputs", JSON.stringify(inputs))
      .attach("supportingDocument", PDF_BYTES, {
        filename: "supporting-document.pdf",
        contentType: "application/pdf",
      });
  }
  return request.send({ inputs });
};

let ctx;

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.cleanup();
  await fs.rm(FORM_UPLOAD_DIR, { recursive: true, force: true }).catch(() => {});
}, 60000);

const login = async (role = "user") => {
  const session = await createAndLogin(ctx, ctx.request, {
    emailVerified: true,
    role,
  });
  return {
    ...session,
    request: ctx.request,
    authHeader: session.authHeader,
  };
};

describe("admin programme form builder", () => {
  it("returns 403 to non-admin users", async () => {
    const user = await login("user");
    const staff = await login("staff");
    const admin = await login("admin");

    for (const session of [user, staff]) {
      const list = await ctx.request
        .get("/api/admin/forms")
        .set(session.authHeader);
      expect(list.status).toBe(403);

      const create = await createProgrammeForm(session, {
        title: "Forbidden form",
        fields: [{ label: "Name", type: "text" }],
      });
      expect(create.status).toBe(403);
    }

    const allowed = await ctx.request
      .get("/api/admin/forms")
      .set(admin.authHeader);
    expect(allowed.status).toBe(200);
    expect(Array.isArray(allowed.body.forms)).toBe(true);
  });

  it("creates, edits, generates stable unique keys, enforces safe fields, and audits lifecycle actions", async () => {
    const admin = await login("admin");

    const blockedLabels = ["Password", "ATM PIN", "Card number", "CVV"];
    for (const label of blockedLabels) {
      const blocked = await createProgrammeForm(admin, {
        title: `Blocked ${label}`,
        fields: [{ label, type: "text", required: true }],
      });
      expect(blocked.status).toBe(400);
      expect(blocked.body.error.code).toBe("BLOCKED_FIELD");
    }

    const emptyDraft = await createProgrammeForm(admin, {
      title: "Empty draft",
      fields: [],
    });
    expect(emptyDraft.status).toBe(201);
    expect(emptyDraft.body.form.status).toBe("draft");
    const openEmpty = await ctx.request
      .post(`/api/admin/forms/${emptyDraft.body.form.id}/open`)
      .set(admin.authHeader)
      .send({});
    expect(openEmpty.status).toBe(400);
    expect(openEmpty.body.error.code).toBe("FORM_FIELDS_REQUIRED");

    const created = await createProgrammeForm(admin, {
      title: "Scholarship Application",
      description: "Apply for the scholarship.",
      instructions: "Answer all questions.",
      turnaroundText: "Reviewed within two working days.",
      price: 0,
      fields: [
        { label: "Full name", type: "text", required: true },
        { label: "BVN", type: "text", required: true, sensitive: false },
        { label: "Full name", type: "text", required: false },
        { label: "NIN", type: "text", required: false, sensitive: false },
        { label: "State", type: "select", options: ["Lagos", "Abuja"] },
        { label: "Passport", type: "file", required: true },
      ],
    });
    expect(created.status).toBe(201);
    const form = created.body.form;
    expect(form.status).toBe("draft");
    expect(form.version).toBe(1);
    expect(form.price).toBe(0);
    expect(form.turnaroundText).toBe("Reviewed within two working days.");
    expect(form.fields.map((entry) => entry.key)).toEqual([
      "fullName",
      "bvn",
      "fullName2",
      "nin",
      "state",
      "passport",
    ]);
    expect(new Set(form.fields.map((entry) => entry.key)).size).toBe(
      form.fields.length,
    );
    expect(form.fields.find((entry) => entry.key === "bvn").sensitive).toBe(true);
    expect(form.fields.find((entry) => entry.key === "nin").sensitive).toBe(true);

    const reordered = [...form.fields].reverse().map((entry) => ({
      ...entry,
      label: entry.key === "fullName" ? "Applicant full name" : entry.label,
    }));
    reordered.push({
      label: "Email address",
      type: "email",
      required: true,
      helpText: "We will send updates here.",
    });

    const editedDraft = await ctx.request
      .patch(`/api/admin/forms/${form.id}`)
      .set(admin.authHeader)
      .send({
        title: "Scholarship Application Updated",
        fields: reordered,
      });
    expect(editedDraft.status).toBe(200);
    expect(editedDraft.body.form.version).toBe(1);
    expect(editedDraft.body.form.title).toBe("Scholarship Application Updated");
    expect(editedDraft.body.form.fields.map((entry) => entry.key)).toEqual([
      "passport",
      "state",
      "nin",
      "fullName2",
      "bvn",
      "fullName",
      "emailAddress",
    ]);
    expect(
      editedDraft.body.form.fields.find((entry) => entry.key === "fullName")
        .label,
    ).toBe("Applicant full name");

    const opened = await ctx.request
      .post(`/api/admin/forms/${form.id}/open`)
      .set(admin.authHeader)
      .send({});
    expect(opened.status).toBe(200);
    expect(opened.body.form.status).toBe("open");

    const updatedPublished = await ctx.request
      .patch(`/api/admin/forms/${form.id}`)
      .set(admin.authHeader)
      .send({ price: 5000 });
    expect(updatedPublished.status).toBe(200);
    expect(updatedPublished.body.form.version).toBe(2);
    expect(updatedPublished.body.form.price).toBe(5000);
    expect(updatedPublished.body.form.status).toBe("open");

    const closed = await ctx.request
      .post(`/api/admin/forms/${form.id}/close`)
      .set(admin.authHeader)
      .send({});
    expect(closed.status).toBe(200);
    expect(closed.body.form.status).toBe("closed");

    const duplicate = await ctx.request
      .post(`/api/admin/forms/${form.id}/duplicate`)
      .set(admin.authHeader)
      .send({});
    expect(duplicate.status).toBe(201);
    expect(duplicate.body.form.status).toBe("draft");
    expect(duplicate.body.form.version).toBe(1);
    expect(duplicate.body.form.slug).toBe(`${form.slug}-copy`);
    expect(duplicate.body.form.fields.map((entry) => entry.key)).toEqual(
      closed.body.form.fields.map((entry) => entry.key),
    );

    const auditActions = await ctx.db
      .collection("audit_logs")
      .find({ resourceType: "form", resourceId: new ObjectId(form.id) })
      .toArray();
    const actions = auditActions.map((entry) => entry.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "admin.form.created",
        "admin.form.updated",
        "admin.form.opened",
        "admin.form.price_changed",
        "admin.form.closed",
      ]),
    );

    const deleted = await ctx.request
      .delete(`/api/admin/forms/${duplicate.body.form.id}`)
      .set(admin.authHeader);
    expect(deleted.status).toBe(200);
    expect(deleted.body.deleted).toBe(true);
    expect(
      await ctx.db
        .collection("forms")
        .countDocuments({ slug: duplicate.body.form.slug }),
    ).toBe(0);
  });

  it("versions published edits, charges the server price, rejects closed/draft forms, and exposes labeled fields/files in admin requests", async () => {
    const admin = await login("admin");
    const user = await login("user");
    await fundWalletDirect(ctx, user.user._id, 20000);

    const created = await createProgrammeForm(admin, {
      title: "Community Grant",
      description: "Grant application.",
      instructions: "Provide accurate details.",
      turnaroundText: "Five working days.",
      price: 1000,
      fields: [
        { label: "NIN", type: "text", required: true, sensitive: false },
        { label: "Full name", type: "text", required: true },
        {
          label: "Supporting document",
          type: "file",
          required: true,
        },
      ],
    });
    expect(created.status).toBe(201);
    const form = created.body.form;
    const opened = await ctx.request
      .post(`/api/admin/forms/${form.id}/open`)
      .set(admin.authHeader)
      .send({});
    expect(opened.status).toBe(200);

    const nin = "12345678901";
    const inputs = {
      nin,
      fullName: "Ada Lovelace",
    };
    const first = await submitForm(user, form.slug, inputs, { file: true });
    expect(first.status).toBe(200);
    expect(first.body.amount).toBe(1000);
    expect(first.body.formVersion).toBe(1);

    const pendingForClosed = await submitForm(user, form.slug, inputs, {
      file: true,
    });
    expect(pendingForClosed.status).toBe(200);

    const edited = await ctx.request
      .patch(`/api/admin/forms/${form.id}`)
      .set(admin.authHeader)
      .send({
        price: 2500,
        fields: [
          { key: "nin", label: "NIN", type: "text", required: true },
          {
            key: "fullName",
            label: "Applicant legal name",
            type: "text",
            required: true,
          },
          {
            key: "supportingDocument",
            label: "Supporting document",
            type: "file",
            required: true,
          },
        ],
      });
    expect(edited.status).toBe(200);
    expect(edited.body.form.version).toBe(2);
    expect(edited.body.form.price).toBe(2500);

    const second = await submitForm(user, form.slug, inputs, { file: true });
    expect(second.status).toBe(200);
    expect(second.body.amount).toBe(2500);
    expect(second.body.formVersion).toBe(2);

    const oldSubmission = await ctx.request
      .get(`/api/forms/${form.slug}/submissions`)
      .set(user.authHeader);
    expect(oldSubmission.status).toBe(200);
    const versions = oldSubmission.body.submissions.map(
      (entry) => entry.formVersion,
    );
    expect(versions).toContain(1);
    expect(versions).toContain(2);

    const adminRequestDetail = await ctx.request
      .get(`/api/admin/requests/${first.body.requestId}`)
      .set(admin.authHeader);
    expect(adminRequestDetail.status).toBe(200);
    const detail = adminRequestDetail.body.request;
    expect(detail.form.version).toBe(1);
    expect(detail.form.fields.map((entry) => entry.label)).toContain("Full name");
    expect(
      detail.form.fields.find((entry) => entry.key === "fullName").label,
    ).toBe("Full name");
    expect(detail.form.uploads).toHaveLength(1);
    expect(detail.form.uploads[0].downloadUrl).toMatch(
      /^\/api\/forms\/uploads\/[a-f0-9]{24}$/,
    );
    expect(JSON.stringify(detail)).not.toContain(nin);

    const adminDecrypted = await ctx.request
      .get(`/api/staff/queue/${first.body.requestId}/inputs`)
      .set(admin.authHeader);
    expect(adminDecrypted.status).toBe(200);
    expect(adminDecrypted.body.inputs.nin).toBe(nin);
    expect(adminDecrypted.body.form.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "fullName", label: "Full name" }),
      ]),
    );

    const decryptionAudit = await ctx.db
      .collection("audit_logs")
      .findOne({
        action: "service.input_decrypted",
        resourceType: "service_request",
        resourceId: new ObjectId(first.body.requestId),
        "metadata.fieldName": "nin",
      });
    expect(decryptionAudit).toBeTruthy();
    expect(decryptionAudit.actorId.toString()).toBe(admin.user.id);

    const closed = await ctx.request
      .post(`/api/admin/forms/${form.id}/close`)
      .set(admin.authHeader)
      .send({});
    expect(closed.status).toBe(200);
    const closedSubmit = await submitForm(user, form.slug, inputs, {
      file: true,
    });
    expect(closedSubmit.status).toBe(403);
    expect(closedSubmit.body.error.code).toBe("FORM_NOT_OPEN");

    const draft = await createProgrammeForm(admin, {
      title: "Draft Programme",
      price: 500,
      fields: [{ label: "Full name", type: "text", required: true }],
    });
    expect(draft.status).toBe(201);
    const draftSubmit = await submitForm(
      user,
      draft.body.form.slug,
      { fullName: "Grace Hopper" },
    );
    expect(draftSubmit.status).toBe(403);
    expect(draftSubmit.body.error.code).toBe("FORM_NOT_OPEN");

    const deleteWithSubmissions = await ctx.request
      .delete(`/api/admin/forms/${form.id}`)
      .set(admin.authHeader);
    expect(deleteWithSubmissions.status).toBe(409);
    expect(deleteWithSubmissions.body.error.code).toBe("FORM_HAS_SUBMISSIONS");

    const list = await ctx.request
      .get("/api/admin/forms")
      .set(admin.authHeader);
    expect(list.status).toBe(200);
    const listed = list.body.forms.find((entry) => entry.id === form.id);
    expect(listed).toMatchObject({
      status: "closed",
      price: 2500,
      version: 2,
      submissionCount: 3,
    });
  });
});
