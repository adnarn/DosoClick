import { describe, it, expect } from "vitest";
import {
  mockRequest,
  DEMO_WALLET,
  resetMockState,
  setMockEnabledNimcServices,
} from "@/utils/mockApi";

describe("mock dashboard data", () => {
  it("returns an obviously fake wallet balance and transactions", async () => {
    const wallet = await mockRequest("/wallet");
    expect(wallet.balance).toBe(DEMO_WALLET.balance);

    const txResponse = await mockRequest("/wallet/transactions?limit=5");
    expect(Array.isArray(txResponse.transactions)).toBe(true);
    expect(txResponse.transactions.length).toBeGreaterThan(0);
    expect(txResponse.transactions[0].title).toMatch(/demo|fake/i);
  });

  it("returns only open forms from mock admin actions and keeps server-side versioning", async () => {
    resetMockState();
    const created = await mockRequest("/admin/forms", {
      method: "POST",
      body: {
        title: "Mock Grant",
        price: 500,
        fields: [
          { label: "NIN", type: "text" },
          { label: "Full name", type: "text" },
        ],
      },
    });
    expect(created.form.status).toBe("draft");
    expect(created.form.version).toBe(1);
    expect(created.form.fields[0]).toMatchObject({
      key: "nin",
      sensitive: true,
    });

    const blocked = await mockRequest("/admin/forms", {
      method: "POST",
      body: {
        title: "Blocked",
        fields: [{ label: "Card number", type: "text" }],
      },
    }).catch((error) => error);
    expect(blocked.code).toBe("BLOCKED_FIELD");

    const opened = await mockRequest(`/admin/forms/${created.form.id}/open`, {
      method: "POST",
    });
    expect(opened.form.status).toBe("open");

    const updated = await mockRequest(`/admin/forms/${created.form.id}`, {
      method: "PATCH",
      body: {
        price: 1000,
        fields: created.form.fields,
      },
    });
    expect(updated.form.version).toBe(2);
    expect(updated.form.price).toBe(1000);

    const list = await mockRequest("/admin/forms");
    expect(list.forms.find((form) => form.id === created.form.id)).toMatchObject(
      {
        status: "open",
        price: 1000,
        version: 2,
        submissionCount: 0,
      },
    );
  });

  it("keeps NIN Validation and IPE Clearance locked per service until enabled in mock mode", async () => {
    resetMockState();
    for (const serviceId of ["nimc-nin-validation", "nimc-ipe-clearance"]) {
      const locked = await mockRequest("/bulk-jobs", {
        method: "POST",
        idempotencyKey: `locked-${serviceId}`,
        body: {
          serviceId,
          nins: serviceId === "nimc-nin-validation" ? "12345678901" : undefined,
          inputs:
            serviceId === "nimc-ipe-clearance"
              ? "IPE1234567890AB"
              : undefined,
        },
      }).catch((error) => error);
      expect(locked.status).toBe(403);
      expect(locked.code).toBe("NIMC_LICENCE_REQUIRED");
    }

    setMockEnabledNimcServices(["nimc-nin-validation"]);
    const ipeStillLocked = await mockRequest("/bulk-jobs", {
      method: "POST",
      idempotencyKey: "still-locked-ipe",
      body: { serviceId: "nimc-ipe-clearance", inputs: "IPE1234567890AB" },
    }).catch((error) => error);
    expect(ipeStillLocked.code).toBe("NIMC_LICENCE_REQUIRED");

    const services = await mockRequest("/services");
    const byId = Object.fromEntries(
      services.services.map((entry) => [entry.id, entry]),
    );
    expect(byId["nimc-nin-validation"].enabled).toBe(true);
    expect(byId["nimc-ipe-clearance"].enabled).toBe(false);
  });

  it("mirrors Task B mock bulk flows for NIN Validation and IPE Clearance", async () => {
    resetMockState();
    setMockEnabledNimcServices(["nimc-nin-validation", "nimc-ipe-clearance"]);

    const services = await mockRequest("/services");
    const ipeService = services.services.find(
      (entry) => entry.id === "nimc-ipe-clearance",
    );
    expect(ipeService.bulk).toMatchObject({
      maxIdsPerSubmission: 100,
      trackingIdPattern: "^[A-Za-z0-9]{15}$",
      columns: [
        "sn",
        "input",
        "status",
        "oldTrackingId",
        "nin",
        "message",
        "date",
        "actions",
      ],
      csvModes: ["success", "failed", "all"],
      copySuccessful: true,
      requiresSlip: false,
      requiresMessage: true,
    });
    expect(
      ipeService.bulk.resultFields.map((field) => ({
        key: field.key,
        optional: field.optional,
      })),
    ).toEqual([
      { key: "oldTrackingId", optional: false },
      { key: "nin", optional: false },
    ]);

    const invalidIpe = await mockRequest("/bulk-jobs", {
      method: "POST",
      idempotencyKey: "ipe-invalid",
      body: { serviceId: "nimc-ipe-clearance", inputs: "IPE1234567890A" },
    }).catch((error) => error);
    expect(invalidIpe.status).toBe(422);
    expect(invalidIpe.code).toBe("VALIDATION_ERROR");

    const submittedIpe = await mockRequest("/bulk-jobs", {
      method: "POST",
      idempotencyKey: "ipe-valid-1",
      body: {
        serviceId: "nimc-ipe-clearance",
        inputs: "IPE112233445566",
      },
    });
    expect(submittedIpe.count).toBe(1);
    expect(submittedIpe.unitPrice).toBe(3000);
    expect(submittedIpe.total).toBe(3000);
    expect(submittedIpe.jobs[0].inputKey).toBe("input");
    expect(submittedIpe.jobs[0].inputMasked).toContain("*");
    expect(JSON.stringify(submittedIpe)).not.toContain("IPE112233445566");

    const before = await mockRequest("/wallet");
    const submitted = await mockRequest("/bulk-jobs", {
      method: "POST",
      idempotencyKey: "val-submit-1",
      body: {
        serviceId: "nimc-nin-validation",
        trackingIds: "12345678901, 12345678901\n10987654321",
      },
    });
    expect(submitted.count).toBe(2);
    expect(submitted.total).toBe(2000);
    expect(submitted.jobs.every((job) => job.inputKey === "nin")).toBe(true);
    const submittedText = JSON.stringify(submitted);
    expect(submittedText).not.toContain("10987654321");
    expect(submittedText).not.toContain("12345678901");

    const replay = await mockRequest("/bulk-jobs", {
      method: "POST",
      idempotencyKey: "val-submit-1",
      body: {
        serviceId: "nimc-nin-validation",
        trackingIds: "55555555555",
      },
    });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.count).toBe(2);
    const after = await mockRequest("/wallet");
    expect(after.balance).toBe(before.balance - 2000);

    const list = await mockRequest(
      "/bulk-jobs?serviceId=nimc-nin-validation&search=10987654321",
    );
    expect(list.jobs).toHaveLength(1);
    expect(list.jobs[0].inputMasked).toContain("*");
    expect(JSON.stringify(list)).not.toContain("10987654321");

    const checked = await mockRequest("/bulk-jobs/check-status", {
      method: "POST",
      body: { serviceId: "nimc-nin-validation", input: "10987654321" },
    });
    expect(checked.job.id).toBe(submitted.jobs[1].id);

    const notSupported = await mockRequest("/bulk-jobs/copy-successful", {
      method: "POST",
      body: { serviceId: "nimc-nin-validation" },
    }).catch((error) => error);
    expect(notSupported.code).toBe("COPY_SUCCESSFUL_NOT_SUPPORTED");

    const adminIpe = await mockRequest(
      "/admin/bulk-jobs?service=nimc-ipe-clearance",
    );
    expect(adminIpe.jobs.length).toBeGreaterThan(0);
    expect(
      adminIpe.jobs.every((job) => job.serviceId === "nimc-ipe-clearance"),
    ).toBe(true);
    const completedIpe = adminIpe.jobs.find(
      (job) => job.id === "mock-bulk-job-6",
    );
    expect(completedIpe).toBeTruthy();
    expect(JSON.stringify(adminIpe)).not.toContain("TRK123456789");
    expect(JSON.stringify(adminIpe)).not.toContain("IPE1234567890AB");
    expect(JSON.stringify(adminIpe)).not.toContain("12345678901");

    const expectedIpeCopyText = [
      completedIpe.inputMasked,
      completedIpe.result.oldTrackingId,
      completedIpe.result.nin,
    ].join("\t");
    const copied = await mockRequest("/bulk-jobs/copy-successful", {
      method: "POST",
      body: { serviceId: "nimc-ipe-clearance" },
    });
    expect(copied.count).toBe(1);
    expect(copied.text).toBe(expectedIpeCopyText);
    expect(copied.text).toContain("*");
    expect(copied.text).not.toContain("IPE1234567890AB");
    expect(copied.text).not.toContain("TRK123456789");
    expect(copied.text).not.toContain("12345678901");

    const adminIpeCopy = await mockRequest(
      `/admin/bulk-jobs/${completedIpe.id}/copy-result`,
      { method: "POST" },
    );
    expect(adminIpeCopy).toMatchObject({
      input: completedIpe.inputMasked,
      oldTrackingId: completedIpe.result.oldTrackingId,
      nin: completedIpe.result.nin,
      text: expectedIpeCopyText,
    });
    expect(JSON.stringify(adminIpeCopy)).not.toContain("IPE1234567890AB");
    expect(JSON.stringify(adminIpeCopy)).not.toContain("TRK123456789");
    expect(JSON.stringify(adminIpeCopy)).not.toContain("12345678901");

    const adminIpeInputCopy = await mockRequest(
      `/admin/bulk-jobs/${completedIpe.id}/copy-tracking-id`,
      { method: "POST" },
    );
    expect(adminIpeInputCopy.inputKey).toBe("input");
    expect(adminIpeInputCopy.input).toBe(completedIpe.inputMasked);
    expect(JSON.stringify(adminIpeInputCopy)).not.toContain("IPE1234567890AB");

    const pendingResultCopy = await mockRequest(
      `/admin/bulk-jobs/${submittedIpe.jobs[0].id}/copy-result`,
      { method: "POST" },
    ).catch((error) => error);
    expect(pendingResultCopy.status).toBe(409);
    expect(pendingResultCopy.code).toBe("RESULT_NOT_AVAILABLE");
  });

  it("uses only obviously fake reserved-account data in mock mode", async () => {
    resetMockState();
    const empty = await mockRequest("/wallet/account");
    expect(empty.account).toBeNull();

    const created = await mockRequest("/wallet/account", {
      method: "POST",
      body: { bvn: "12345678901", consent: true },
    });
    expect(created.account.accounts[0]).toMatchObject({
      bankName: "Demo Bank",
      accountNumber: "0000000000",
    });
    expect(JSON.stringify(created)).not.toContain("12345678901");
  });
});
