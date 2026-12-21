import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { ObjectId } from "mongodb";

import {
  createAndLogin,
  createTestContext,
} from "./helpers.js";

describe("admin staff management", () => {
  let ctx;

  beforeAll(async () => {
    ctx = await createTestContext();
  }, 120000);

  afterAll(async () => {
    await ctx.cleanup();
  }, 60000);

  it("allows an admin to update a user's details and password", async () => {
    const admin = await createAndLogin(ctx, ctx.request, {
      email: `staffadmin_${Date.now()}@example.com`,
      role: "admin",
      name: "Staff Admin",
    });

    const created = await ctx.request
      .post("/api/admin/users")
      .set(admin.authHeader)
      .send({
        email: `staff_update_${Date.now()}@example.com`,
        password: "OriginalPassword123!",
        name: "Staff Original",
        role: "staff",
      });
    expect(created.status).toBe(201);
    const staffId = created.body.user.id;
    const originalEmail = created.body.user.email;

    const login = await ctx.request
      .post("/api/auth/login")
      .send({ email: originalEmail, password: "OriginalPassword123!" });
    expect(login.status).toBe(200);

    const refreshedEmail = `staff_updated_${Date.now()}@example.com`;
    const updated = await ctx.request
      .patch(`/api/admin/users/${staffId}`)
      .set(admin.authHeader)
      .send({
        name: "Staff Updated",
        email: refreshedEmail,
        phone: "08012345678",
        role: "staff",
        password: "UpdatedPassword123!",
      });

    expect(updated.status).toBe(200);
    expect(updated.body.success).toBe(true);
    expect(updated.body.user).toMatchObject({
      id: staffId,
      name: "Staff Updated",
      email: refreshedEmail,
      phone: "08012345678",
      role: "staff",
      status: "active",
    });
    expect(updated.body.user).not.toHaveProperty("passwordHash");

    const stored = await ctx.db
      .collection("users")
      .findOne({ emailNormalized: refreshedEmail.toLowerCase() });
    expect(stored).toBeTruthy();
    expect(stored.passwordHash).toBeTruthy();
    expect(stored.passwordHash).not.toContain("UpdatedPassword123!");

    const tokens = await ctx.db
      .collection("refresh_tokens")
      .find({ userId: stored._id })
      .toArray();
    expect(tokens.length).toBeGreaterThan(0);
    expect(tokens.every((token) => Boolean(token.revokedAt))).toBe(true);

    const oldPasswordLogin = await ctx.request
      .post("/api/auth/login")
      .send({ email: refreshedEmail, password: "OriginalPassword123!" });
    expect(oldPasswordLogin.status).toBe(401);

    const newPasswordLogin = await ctx.request
      .post("/api/auth/login")
      .send({ email: refreshedEmail, password: "UpdatedPassword123!" });
    expect(newPasswordLogin.status).toBe(200);
    expect(newPasswordLogin.body.user).toMatchObject({
      id: staffId,
      email: refreshedEmail,
      name: "Staff Updated",
    });

    const audits = await ctx.db
      .collection("audit_logs")
      .find({ resourceId: stored._id })
      .toArray();
    const actions = audits.map((entry) => entry.action);
    expect(actions).toContain("admin.user.updated");
    expect(actions).toContain("admin.user.password_reset");
    expect(JSON.stringify(audits)).not.toContain("UpdatedPassword123!");
    expect(JSON.stringify(audits)).not.toContain(stored.passwordHash);
  });

  it("supports separate password reset and rejects duplicate email updates", async () => {
    const admin = await createAndLogin(ctx, ctx.request, {
      email: `staffadmin2_${Date.now()}@example.com`,
      role: "admin",
      name: "Staff Admin Two",
    });
    const first = await ctx.request
      .post("/api/admin/users")
      .set(admin.authHeader)
      .send({
        email: `dupe_one_${Date.now()}@example.com`,
        password: "OriginalPassword123!",
        name: "Dupe One",
        role: "staff",
      });
    const second = await ctx.request
      .post("/api/admin/users")
      .set(admin.authHeader)
      .send({
        email: `dupe_two_${Date.now()}@example.com`,
        password: "OriginalPassword123!",
        name: "Dupe Two",
        role: "staff",
      });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    const duplicate = await ctx.request
      .patch(`/api/admin/users/${second.body.user.id}`)
      .set(admin.authHeader)
      .send({
        email: first.body.user.email,
        password: "ShouldNotApply123!",
      });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("EMAIL_TAKEN");

    const unchangedLogin = await ctx.request
      .post("/api/auth/login")
      .send({
        email: second.body.user.email,
        password: "OriginalPassword123!",
      });
    expect(unchangedLogin.status).toBe(200);

    const weak = await ctx.request
      .post(`/api/admin/users/${first.body.user.id}/password`)
      .set(admin.authHeader)
      .send({ password: "password" });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe("WEAK_PASSWORD");

    const reset = await ctx.request
      .post(`/api/admin/users/${first.body.user.id}/password`)
      .set(admin.authHeader)
      .send({ password: "SeparateReset123!" });
    expect(reset.status).toBe(200);

    const login = await ctx.request
      .post("/api/auth/login")
      .send({ email: first.body.user.email, password: "SeparateReset123!" });
    expect(login.status).toBe(200);
  });

  it("allows an admin to delete a user and blocks self, last-admin, and non-admin deletion", async () => {
    const admin = await createAndLogin(ctx, ctx.request, {
      email: `staffadmin3_${Date.now()}@example.com`,
      role: "admin",
      name: "Staff Admin Three",
    });
    const staffCreated = await ctx.request
      .post("/api/admin/users")
      .set(admin.authHeader)
      .send({
        email: `delete_target_${Date.now()}@example.com`,
        password: "OriginalPassword123!",
        name: "Delete Target",
        role: "staff",
      });
    expect(staffCreated.status).toBe(201);
    const staffId = staffCreated.body.user.id;
    const staffObjectId = new ObjectId(staffId);

    const staffLogin = await ctx.request
      .post("/api/auth/login")
      .send({
        email: staffCreated.body.user.email,
        password: "OriginalPassword123!",
      });
    expect(staffLogin.status).toBe(200);
    const staffDenied = await ctx.request
      .delete(`/api/admin/users/${staffId}`)
      .set("Authorization", `Bearer ${staffLogin.body.accessToken}`);
    expect(staffDenied.status).toBe(403);

    expect(
      await ctx.db.collection("wallets").countDocuments({ userId: staffObjectId }),
    ).toBe(1);

    const deleted = await ctx.request
      .delete(`/api/admin/users/${staffId}`)
      .set(admin.authHeader);
    expect(deleted.status).toBe(200);
    expect(deleted.body).toMatchObject({
      success: true,
      deleted: true,
      id: staffId,
    });
    expect(deleted.body.user).toMatchObject({
      id: staffId,
      email: staffCreated.body.user.email,
      name: "Delete Target",
    });

    expect(
      await ctx.db.collection("users").findOne({ _id: staffObjectId }),
    ).toBeNull();
    expect(
      await ctx.db.collection("refresh_tokens").countDocuments({ userId: staffObjectId }),
    ).toBe(0);
    // Financial state is preserved even after the account is deleted.
    expect(
      await ctx.db.collection("wallets").countDocuments({ userId: staffObjectId }),
    ).toBe(1);

    const audit = await ctx.db
      .collection("audit_logs")
      .findOne({ action: "admin.user.deleted", resourceId: staffObjectId });
    expect(audit).toBeTruthy();
    expect(audit.actorId.toString()).toBe(admin.user.id);

    const deletedAgain = await ctx.request
      .delete(`/api/admin/users/${staffId}`)
      .set(admin.authHeader);
    expect(deletedAgain.status).toBe(404);

    const nonAdmin = await createAndLogin(ctx, ctx.request, {
      email: `nonadmin_delete_${Date.now()}@example.com`,
      role: "user",
      name: "Non Admin Delete",
    });
    const forbiddenDelete = await ctx.request
      .delete(`/api/admin/users/${staffId}`)
      .set(nonAdmin.authHeader);
    expect(forbiddenDelete.status).toBe(403);

    // Make this admin the only admin to verify last-admin protection.
    await ctx.db.collection("users").updateMany(
      { role: "admin", _id: { $ne: new ObjectId(admin.user.id) } },
      { $set: { role: "staff" } },
    );
    const lastAdminDeleted = await ctx.request
      .delete(`/api/admin/users/${admin.user.id}`)
      .set(admin.authHeader);
    expect(lastAdminDeleted.status).toBe(403);
    expect(lastAdminDeleted.body.error.code).toBe("CANNOT_DELETE_LAST_ADMIN");

    // With another admin present, self-delete is still blocked explicitly.
    await createAndLogin(ctx, ctx.request, {
      email: `staffadmin_other_${Date.now()}@example.com`,
      role: "admin",
      name: "Other Admin",
    });
    const selfDelete = await ctx.request
      .delete(`/api/admin/users/${admin.user.id}`)
      .set(admin.authHeader);
    expect(selfDelete.status).toBe(403);
    expect(selfDelete.body.error.code).toBe("CANNOT_DELETE_SELF");
  });

  it("protects the last admin on update and denies non-admin updates", async () => {
    const admin = await createAndLogin(ctx, ctx.request, {
      email: `staffadmin5_${Date.now()}@example.com`,
      role: "admin",
      name: "Staff Admin Five",
    });
    // Make this account the only admin so last-admin protections apply.
    await ctx.db.collection("users").updateMany(
      { role: "admin", _id: { $ne: new ObjectId(admin.user.id) } },
      { $set: { role: "staff" } },
    );
    const demote = await ctx.request
      .patch(`/api/admin/users/${admin.user.id}`)
      .set(admin.authHeader)
      .send({ role: "staff" });
    expect(demote.status).toBe(403);
    expect(demote.body.error.code).toBe("CANNOT_DEMOTE_LAST_ADMIN");

    const suspend = await ctx.request
      .patch(`/api/admin/users/${admin.user.id}`)
      .set(admin.authHeader)
      .send({ status: "suspended" });
    expect(suspend.status).toBe(403);
    expect(suspend.body.error.code).toBe("CANNOT_SUSPEND_LAST_ADMIN");

    const target = await createAndLogin(ctx, ctx.request, {
      email: `update_target_${Date.now()}@example.com`,
      role: "user",
      name: "Update Target",
    });
    const forbidden = await ctx.request
      .patch(`/api/admin/users/${target.user.id}`)
      .set(target.authHeader)
      .send({ name: "Should Not Change" });
    expect(forbidden.status).toBe(403);
  });

  it("rejects empty update payloads and invalid user ids", async () => {
    const admin = await createAndLogin(ctx, ctx.request, {
      email: `staffadmin4_${Date.now()}@example.com`,
      role: "admin",
      name: "Staff Admin Four",
    });

    const empty = await ctx.request
      .patch(`/api/admin/users/${admin.user.id}`)
      .set(admin.authHeader)
      .send({});
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe("VALIDATION_ERROR");

    const invalidId = await ctx.request
      .delete("/api/admin/users/not-an-object-id")
      .set(admin.authHeader);
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe("INVALID_USER_ID");

    const missing = await ctx.request
      .put("/api/admin/users/507f1f77bcf86cd799439011")
      .set(admin.authHeader)
      .send({ name: "Missing User" });
    expect(missing.status).toBe(404);
  });
});
