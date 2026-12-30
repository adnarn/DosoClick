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

  it("mirrors owner full-value reveal, copy, and full CSV plus admin full input access and retention redaction", async () => {
    resetMockState();
    setMockEnabledNimcServices([
      "nimc-nin-personalization",
      "nimc-nin-validation",
      "nimc-mod-validation",
      "nimc-ipe-clearance",
    ]);

    // Default lists stay masked and expose explicit non-redacted retention flags.
    const list = await mockRequest(
      "/bulk-jobs?serviceId=nimc-nin-personalization&limit=100",
    );
    const completed = list.jobs.find((job) => job.id === "mock-bulk-job-1");
    expect(completed).toBeTruthy();
    expect(completed.inputMasked).toContain("*");
    expect(completed.result.name).toContain("*");
    expect(completed.result.nin).toContain("*");
    expect(completed.inputRedacted).toBe(false);
    expect(completed.resultRedacted).toBe(false);
    expect(completed.retentionRedacted).toBe(false);
    expect(completed.redactedByRetention).toBe(false);
    expect(completed.retention).toEqual({
      redacted: false,
      inputRedacted: false,
      resultRedacted: false,
      message: null,
    });
    const listText = JSON.stringify(list);
    expect(listText).not.toContain("DEMO123456");
    expect(listText).not.toContain("Adaeze Okafor");
    expect(listText).not.toContain("12345678901");

    // Owner reveal returns the full values, including via the alias route.
    const reveal = await mockRequest("/bulk-jobs/mock-bulk-job-1/reveal", {
      method: "POST",
    });
    expect(reveal).toMatchObject({
      inputKey: "trackingId",
      input: "DEMO123456",
      fields: ["name", "nin"],
    });
    expect(reveal.result).toMatchObject({
      name: "Adaeze Okafor",
      nin: "12345678901",
      message: "Official slip ready.",
    });
    const revealAlias = await mockRequest(
      "/bulk-jobs/mock-bulk-job-4/reveal-result",
      { method: "POST" },
    );
    expect(revealAlias.input).toBe("12345678901");
    expect(revealAlias.result.dateOfBirth).toBe("1990-05-14");
    expect(revealAlias.fields).toEqual(["dateOfBirth"]);

    // Only completed jobs can be revealed or copied in full.
    const pendingReveal = await mockRequest(
      "/bulk-jobs/mock-bulk-job-2/reveal",
      { method: "POST" },
    ).catch((error) => error);
    expect(pendingReveal.status).toBe(409);
    expect(pendingReveal.code).toBe("RESULT_NOT_AVAILABLE");
    const missing = await mockRequest("/bulk-jobs/missing-job/reveal", {
      method: "POST",
    }).catch((error) => error);
    expect(missing.status).toBe(404);

    // Owner per-job and service-level full copies.
    const fullLine = ["DEMO123456", "Adaeze Okafor", "12345678901"].join("\t");
    const copyJob = await mockRequest(
      "/bulk-jobs/mock-bulk-job-1/copy-successful-full",
      { method: "POST" },
    );
    expect(copyJob).toMatchObject({
      input: "DEMO123456",
      name: "Adaeze Okafor",
      nin: "12345678901",
      text: fullLine,
    });
    const copyService = await mockRequest("/bulk-jobs/copy-successful-full", {
      method: "POST",
      body: { serviceId: "nimc-nin-validation" },
    });
    expect(copyService.count).toBe(1);
    expect(copyService.text).toBe("12345678901\t1990-05-14");

    // Owner full-value CSV (POST and GET).
    const exportPost = await mockRequest(
      "/bulk-jobs/export-successful-full",
      {
        method: "POST",
        body: { serviceId: "nimc-nin-validation" },
      },
    );
    expect(exportPost.count).toBe(1);
    expect(exportPost.csv).toContain(
      "S/N,NIN,Status,DOB,Message,Date / time",
    );
    expect(exportPost.csv).toContain(
      "1,12345678901,Completed,1990-05-14,Record validated.",
    );
    expect(exportPost.filename).toMatch(
      /^nimc-nin-validation-successful-full-\d{4}-\d{2}-\d{2}\.csv$/,
    );
    const exportGet = await mockRequest(
      "/bulk-jobs/export-successful-full?serviceId=nimc-nin-personalization",
      { method: "GET" },
    );
    expect(exportGet.count).toBe(1);
    expect(exportGet.csv).toContain(
      "Reference,Service,Tracking ID,Status,Amount,Currency,Name,NIN,Message,Slip available,Created at,Updated at",
    );
    expect(exportGet.csv).toContain(
      "DEMO123456,Completed,5000,NGN,Adaeze Okafor,12345678901",
    );
    expect(exportGet.csv).not.toContain("DEMO789012");

    // Admin full-input routes bypass the masked copy routes and keep jobs masked.
    const adminReveal = await mockRequest(
      "/admin/bulk-jobs/mock-bulk-job-6/reveal-input",
      { method: "POST" },
    );
    expect(adminReveal).toMatchObject({
      inputKey: "input",
      input: "IPE1234567890AB",
      inputs: { input: "IPE1234567890AB" },
    });
    expect(JSON.stringify(adminReveal.job)).not.toContain("IPE1234567890AB");
    expect(JSON.stringify(adminReveal.job)).not.toContain("TRK123456789");
    expect(JSON.stringify(adminReveal.job)).not.toContain("12345678901");
    const adminCopy = await mockRequest(
      "/admin/bulk-jobs/mock-bulk-job-4/copy-input",
      { method: "GET" },
    );
    expect(adminCopy).toMatchObject({
      inputKey: "nin",
      input: "12345678901",
      inputs: { nin: "12345678901" },
    });
    // Masked admin copy-tracking-id contract remains unchanged for IPE.
    const adminMaskedCopy = await mockRequest(
      "/admin/bulk-jobs/mock-bulk-job-6/copy-tracking-id",
      { method: "POST" },
    );
    expect(adminMaskedCopy.input).toBe(adminReveal.job.inputMasked);
    expect(adminMaskedCopy.input).not.toBe("IPE1234567890AB");
    expect(adminMaskedCopy.input).not.toContain("IPE1234567890AB");

    // Retention-redacted seed record is flagged, masked, and refuses full access.
    const redactedList = await mockRequest(
      "/bulk-jobs?serviceId=nimc-mod-validation&limit=100",
    );
    const redacted = redactedList.jobs.find(
      (job) => job.id === "mock-bulk-job-10",
    );
    expect(redacted).toBeTruthy();
    expect(redacted.inputMasked).toBe("[REDACTED]");
    expect(redacted.result.dateOfBirth).toBe("[REDACTED]");
    expect(redacted.inputRedacted).toBe(true);
    expect(redacted.resultRedacted).toBe(true);
    expect(redacted.retentionRedacted).toBe(true);
    expect(redacted.redactedByRetention).toBe(true);
    expect(redacted.retention).toMatchObject({
      redacted: true,
      inputRedacted: true,
      resultRedacted: true,
    });
    expect(redacted.retention.message).toMatch(
      /redacted by the retention policy/i,
    );
    const redactedListText = JSON.stringify(redactedList);
    expect(redactedListText).not.toContain("11122233344");
    expect(redactedListText).not.toContain("1980-01-01");

    const expectRetentionConflict = (response) => {
      expect(response.status).toBe(409);
      expect(response.code).toBe("REDACTED_BY_RETENTION");
      expect(response.message).toMatch(/redacted by the retention policy/i);
    };
    expectRetentionConflict(
      await mockRequest("/bulk-jobs/mock-bulk-job-10/reveal", {
        method: "POST",
      }).catch((error) => error),
    );
    expectRetentionConflict(
      await mockRequest("/bulk-jobs/mock-bulk-job-10/copy-successful-full", {
        method: "POST",
      }).catch((error) => error),
    );
    expectRetentionConflict(
      await mockRequest("/bulk-jobs/export-successful-full", {
        method: "POST",
        body: { serviceId: "nimc-mod-validation" },
      }).catch((error) => error),
    );
    expectRetentionConflict(
      await mockRequest("/admin/bulk-jobs/mock-bulk-job-10/reveal-input", {
        method: "POST",
      }).catch((error) => error),
    );
    expectRetentionConflict(
      await mockRequest("/admin/bulk-jobs/mock-bulk-job-10/copy-input", {
        method: "GET",
      }).catch((error) => error),
    );
  });

  it("supports atomic multi-PIN purchases and partial item refunds in mock mode", async () => {
    resetMockState();
    const purchased = await mockRequest("/services/waec-checker-pin", {
      method: "POST",
      idempotencyKey: "mock-multi-pin-key",
      body: { inputs: {}, quantity: 2 },
    });
    expect(purchased).toMatchObject({
      success: true,
      amount: 7000,
      quantity: 2,
      balance: DEMO_WALLET.balance - 7000,
      result: { type: "pin", title: "PIN ready", quantity: 2 },
    });
    expect(purchased.result.pins).toHaveLength(2);

    const replay = await mockRequest("/services/waec-checker-pin", {
      method: "POST",
      idempotencyKey: "mock-multi-pin-key",
      body: { inputs: {}, quantity: 2 },
    });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.balance).toBe(purchased.balance);

    const reveal = await mockRequest(`/requests/${purchased.requestId}/pin`);
    expect(reveal.pins).toHaveLength(2);

    const list = await mockRequest(
      "/services/waec-checker-pin/requests?page=1&limit=10",
    );
    expect(list.requests).toHaveLength(1);
    expect(list.requests[0]).toMatchObject({ quantity: 2, price: 7000 });

    const sold = await mockRequest(
      "/admin/pin-stock?serviceId=waec-checker-pin&status=sold",
    );
    expect(sold.items).toHaveLength(2);
    const [firstItem, secondItem] = sold.items;

    const partial = await mockRequest(
      `/admin/pin-stock/${firstItem.id}/refund`,
      {
        method: "POST",
        body: { reason: "Faulty first PIN" },
      },
    );
    expect(partial).toMatchObject({
      success: true,
      balanceAfter: DEMO_WALLET.balance - 3500,
      idempotentReplay: false,
    });
    const partialReplay = await mockRequest(
      `/admin/pin-stock/${firstItem.id}/refund`,
      {
        method: "POST",
        body: { reason: "Faulty first PIN" },
      },
    );
    expect(partialReplay).toMatchObject({
      balanceAfter: DEMO_WALLET.balance - 3500,
      idempotentReplay: true,
    });

    const remaining = await mockRequest(`/requests/${purchased.requestId}/pin`);
    expect(remaining.pins).toEqual([
      {
        pin: purchased.result.pins[1].pin,
        serial: purchased.result.pins[1].serial,
      },
    ]);
    const partialRequests = await mockRequest(
      "/services/waec-checker-pin/requests?page=1&limit=10",
    );
    expect(partialRequests.requests[0].status).toBe("completed");
    expect(partialRequests.requests[0].quantity).toBe(2);

    const finalRefund = await mockRequest(
      `/admin/pin-stock/${secondItem.id}/refund`,
      {
        method: "POST",
        body: { reason: "Faulty second PIN" },
      },
    );
    expect(finalRefund).toMatchObject({
      success: true,
      balanceAfter: DEMO_WALLET.balance,
      idempotentReplay: false,
    });
    const hidden = await mockRequest(
      `/requests/${purchased.requestId}/pin`,
    ).catch((error) => error);
    expect(hidden.status).toBe(404);
    const card = await mockRequest(
      `/requests/${purchased.requestId}/pin-card`,
    ).catch((error) => error);
    expect(card.status).toBe(409);
    expect(card.code).toBe("PIN_CARD_REFUNDED");

    const credits = await mockRequest("/wallet/transactions");
    const refunds = credits.transactions.filter(
      (entry) => entry.type === "credit" && entry.reason === "refund",
    );
    expect(refunds).toHaveLength(2);
    expect(
      refunds.reduce((sum, entry) => sum + entry.amount, 0),
    ).toBe(7000);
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
