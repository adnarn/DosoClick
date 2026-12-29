import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { toast } from "react-toastify";

import StaffQueuePage from "./queue";

const state = vi.hoisted(() => ({ api: null, user: null }));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => state.api,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => state.user,
}));

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const bulkRequest = (overrides = {}) => ({
  id: "bulk-job-1",
  serviceId: "nimc-nin-personalization",
  serviceName: "NIN Personalization",
  status: "processing",
  amount: 5000,
  currency: "NGN",
  maskedInputs: { trackingId: "AB***23" },
  trackingIdMasked: "AB***23",
  isBulkJob: true,
  requestType: "bulk_job",
  claimedBy: "staff-1",
  slipAvailable: false,
  hasSlip: false,
  createdAt: "2026-12-01T10:00:00.000Z",
  ...overrides,
});

const setupApi = ({ requests = [bulkRequest()], post } = {}) => {
  const get = vi.fn(async (endpoint) => {
    if (endpoint === "/staff/queue/stats") {
      return {
        stats: {
          pending: 0,
          processing: requests.length,
          completed: 0,
          rejected: 0,
          pendingTooLong: 0,
        },
      };
    }
    return {
      success: true,
      requests,
      pagination: {
        page: 1,
        limit: 10,
        total: requests.length,
        totalPages: 1,
      },
    };
  });
  state.api = {
    get,
    post: post || vi.fn().mockResolvedValue({ success: true }),
    mockMode: false,
    apiConfigured: true,
  };
  state.user = { currentUser: { id: "staff-1", role: "staff" } };
  return { get, post: state.api.post };
};

const renderQueue = () =>
  render(
    <MemoryRouter>
      <StaffQueuePage />
    </MemoryRouter>,
  );

const chooseFile = (input, file) => {
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [file],
  });
  fireEvent.change(input);
};

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  delete navigator.clipboard;
  state.api = null;
  state.user = null;
});

describe("staff queue bulk job handling", () => {
  it("shows the masked tracking ID and uploads the official slip PDF with optional name and NIN", async () => {
    const { post } = setupApi();
    renderQueue();

    expect(await screen.findByText("NIN Personalization")).toBeTruthy();
    expect(screen.getByText("Bulk job")).toBeTruthy();
    expect(screen.getByText("AB***23")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Complete" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      screen.getByRole("heading", {
        name: "Complete bulk job with official slip",
      }),
    ).toBeTruthy();
    expect(dialog.textContent).toContain("AB***23");
    expect(
      screen.getByRole("button", { name: "Complete with official slip" })
        .disabled,
    ).toBe(true);

    const file = new File(["%PDF-1.4\n%test slip"], "official-slip.pdf", {
      type: "application/pdf",
    });
    chooseFile(screen.getByLabelText("Official slip PDF"), file);
    fireEvent.change(screen.getByLabelText("Recipient name"), {
      target: { value: "Adaeze Okafor" },
    });
    fireEvent.change(screen.getByLabelText("Recipient NIN"), {
      target: { value: "12345678901" },
    });
    fireEvent.change(screen.getByLabelText("Completion message"), {
      target: { value: "Official slip ready for pickup." },
    });

    const submit = screen.getByRole("button", {
      name: "Complete with official slip",
    });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);

    await waitFor(() => {
      expect(post).toHaveBeenCalledTimes(1);
    });
    const [endpoint, body, options] = post.mock.calls[0];
    expect(endpoint).toBe("/staff/queue/bulk-job-1/complete");
    expect(options).toEqual({ auth: true });
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("file")).toBe(file);
    expect(body.get("name")).toBe("Adaeze Okafor");
    expect(body.get("nin")).toBe("12345678901");
    expect(JSON.parse(body.get("result"))).toEqual({
      title: "NIN Personalization completed",
      message: "Official slip ready for pickup.",
    });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("rejects non-PDF files, invalid NIN, and invalid names before uploading", async () => {
    const { post } = setupApi();
    renderQueue();
    await screen.findByText("NIN Personalization");

    fireEvent.click(screen.getByRole("button", { name: "Complete" }));
    const fileInput = screen.getByLabelText("Official slip PDF");

    chooseFile(
      fileInput,
      new File(["not a pdf"], "slip.jpg", { type: "image/jpeg" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Complete with official slip" }),
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "The official slip must be a PDF file.",
    );
    expect(post).not.toHaveBeenCalled();

    chooseFile(
      fileInput,
      new File(["%PDF-1.4\n%test"], "official-slip.pdf", {
        type: "application/pdf",
      }),
    );
    fireEvent.change(screen.getByLabelText("Recipient NIN"), {
      target: { value: "123" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Complete with official slip" }),
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Enter a valid 11-digit NIN.",
    );
    expect(post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Recipient NIN"), {
      target: { value: "12345678901" },
    });
    fireEvent.change(screen.getByLabelText("Recipient name"), {
      target: { value: "A" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Complete with official slip" }),
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Enter a valid name (2-80 letters).",
    );
    expect(post).not.toHaveBeenCalled();
  });

  it("rejects a bulk job with a reason and relies on the single automatic refund", async () => {
    const { post } = setupApi();
    const promptSpy = vi
      .spyOn(window, "prompt")
      .mockReturnValue("NIN record not found at NIMC.");
    renderQueue();
    await screen.findByText("NIN Personalization");

    fireEvent.click(screen.getByRole("button", { name: "Mark failed" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/staff/queue/bulk-job-1/reject",
        { reason: "NIN record not found at NIMC." },
        { auth: true },
      );
    });
    expect(promptSpy.mock.calls[0][0]).toMatch(/refunded once/i);
  });

  it("completes a NIN Validation bulk job with a required DOB and no file", async () => {
    const { post } = setupApi({
      requests: [
        bulkRequest({
          id: "bulk-val-1",
          serviceId: "nimc-nin-validation",
          serviceName: "NIN Validation",
          inputKey: "nin",
          inputMasked: "12*******01",
          maskedInput: "12*******01",
          ninMasked: "12*******01",
          maskedInputs: { nin: "12*******01" },
          trackingIdMasked: undefined,
        }),
      ],
    });
    renderQueue();

    expect(await screen.findByText("NIN Validation")).toBeTruthy();
    expect(screen.getByText("NIN:")).toBeTruthy();
    expect(screen.getByText("12*******01")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Complete" }));
    await screen.findByRole("dialog");
    expect(
      screen.getByRole("heading", { name: "Complete bulk job" }),
    ).toBeTruthy();
    expect(screen.getByLabelText("Result file")).toBeTruthy();
    expect(screen.getByLabelText("Date of birth")).toBeTruthy();
    expect(screen.queryByLabelText("Official slip PDF")).toBeNull();
    expect(screen.queryByLabelText("Recipient name")).toBeNull();
    expect(screen.queryByLabelText("Recipient NIN")).toBeNull();
    expect(screen.queryByLabelText("Old tracking ID")).toBeNull();

    // Missing DOB is blocked client-side before any request is sent.
    fireEvent.click(screen.getByRole("button", { name: "Complete job" }));
    expect(screen.getByRole("alert").textContent).toContain(
      "Enter the date of birth.",
    );
    expect(post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Date of birth"), {
      target: { value: "1990-05-14" },
    });
    fireEvent.change(screen.getByLabelText("Completion message"), {
      target: { value: "NIN validated successfully." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Complete job" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledTimes(1);
    });
    const [endpoint, body] = post.mock.calls[0];
    expect(endpoint).toBe("/staff/queue/bulk-val-1/complete");
    expect(body.get("dateOfBirth")).toBe("1990-05-14");
    expect(body.get("file")).toBeNull();
    expect(body.get("name")).toBeNull();
    expect(body.get("nin")).toBeNull();
    expect(body.get("oldTrackingId")).toBeNull();
    const result = JSON.parse(body.get("result"));
    expect(result.title).toBe("NIN Validation completed");
    expect(result.message).toBe("NIN validated successfully.");
  });

  it("completes a Mod Validation bulk job with DOB, message, and an optional result file", async () => {
    const { post } = setupApi({
      requests: [
        bulkRequest({
          id: "bulk-mod-1",
          serviceId: "nimc-mod-validation",
          serviceName: "Mod Validation",
          amount: 1500,
          inputKey: "nin",
          inputMasked: "45*******34",
          maskedInput: "45*******34",
          ninMasked: "45*******34",
          maskedInputs: { nin: "45*******34" },
          trackingIdMasked: undefined,
        }),
      ],
    });
    renderQueue();

    expect(await screen.findByText("Mod Validation")).toBeTruthy();
    expect(screen.getByText("NIN:")).toBeTruthy();
    expect(screen.getByText("45*******34")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Complete" }));
    await screen.findByRole("dialog");
    expect(
      screen.getByRole("heading", { name: "Complete bulk job" }),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Recipient name")).toBeNull();
    expect(screen.queryByLabelText("Recipient NIN")).toBeNull();
    expect(screen.queryByLabelText("Old tracking ID")).toBeNull();

    chooseFile(
      screen.getByLabelText("Result file"),
      new File(["result"], "mod-result.png", { type: "image/png" }),
    );
    fireEvent.change(screen.getByLabelText("Date of birth"), {
      target: { value: "1985-11-02" },
    });
    fireEvent.change(screen.getByLabelText("Completion message"), {
      target: { value: "Modification record validated." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Complete job" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledTimes(1);
    });
    const [endpoint, body] = post.mock.calls[0];
    expect(endpoint).toBe("/staff/queue/bulk-mod-1/complete");
    expect(body.get("dateOfBirth")).toBe("1985-11-02");
    expect(body.get("file").name).toBe("mod-result.png");
    expect(body.get("name")).toBeNull();
    expect(body.get("nin")).toBeNull();
    expect(body.get("oldTrackingId")).toBeNull();
    const result = JSON.parse(body.get("result"));
    expect(result.title).toBe("Mod Validation completed");
    expect(result.message).toBe("Modification record validated.");
  });

  it("completes an IPE Clearance bulk job with required old tracking ID, NIN, and message, and an optional result file", async () => {
    const { post } = setupApi({
      requests: [
        bulkRequest({
          id: "bulk-ipe-1",
          serviceId: "nimc-ipe-clearance",
          serviceName: "IPE Clearance",
          amount: 3000,
          inputKey: "input",
          inputMasked: "IP************AB",
          maskedInput: "IP************AB",
          maskedInputs: { input: "IP************AB" },
          trackingIdMasked: undefined,
        }),
      ],
    });
    renderQueue();

    expect(await screen.findByText("IPE Clearance")).toBeTruthy();
    expect(screen.getByText("Input:")).toBeTruthy();
    expect(screen.getByText("IP************AB")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Complete" }));
    await screen.findByRole("dialog");
    expect(
      screen.getByRole("heading", { name: "Complete bulk job" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("heading", {
        name: "Complete bulk job with official slip",
      }),
    ).toBeNull();
    expect(
      screen.getByText(
        /Enter the old tracking ID, NIN, and customer message/,
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText("Old tracking ID")).toBeTruthy();
    expect(screen.getByLabelText("Recipient NIN")).toBeTruthy();
    expect(screen.getByLabelText("Completion message")).toBeTruthy();
    expect(screen.getByLabelText("Result file")).toBeTruthy();
    expect(screen.queryByLabelText("Official slip PDF")).toBeNull();
    expect(screen.queryByLabelText("Recipient name")).toBeNull();
    expect(screen.queryByLabelText("Date of birth")).toBeNull();
    const submit = screen.getByRole("button", { name: "Complete job" });
    expect(submit.disabled).toBe(false);

    fireEvent.click(submit);
    expect(screen.getByRole("alert").textContent).toContain(
      "Enter the old tracking ID.",
    );
    expect(post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Old tracking ID"), {
      target: { value: "OLD-TRK-123456" },
    });
    fireEvent.click(submit);
    expect(screen.getByRole("alert").textContent).toContain("Enter the NIN.");
    expect(post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Recipient NIN"), {
      target: { value: "34567890123" },
    });
    fireEvent.click(submit);
    expect(screen.getByRole("alert").textContent).toContain(
      "Enter a message for the customer.",
    );
    expect(post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Completion message"), {
      target: { value: "IPE clearance completed." },
    });
    fireEvent.click(submit);

    await waitFor(() => {
      expect(post).toHaveBeenCalledTimes(1);
    });
    const [endpoint, body, options] = post.mock.calls[0];
    expect(endpoint).toBe("/staff/queue/bulk-ipe-1/complete");
    expect(options).toEqual({ auth: true });
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("file")).toBeNull();
    expect(body.get("oldTrackingId")).toBe("OLD-TRK-123456");
    expect(body.get("nin")).toBe("34567890123");
    expect(body.get("name")).toBeNull();
    expect(body.get("dateOfBirth")).toBeNull();
    expect(JSON.parse(body.get("result"))).toEqual({
      title: "IPE Clearance completed",
      message: "IPE clearance completed.",
    });
  });

  it("keeps the non-bulk completion flow as a single manual result call", async () => {
    const { post } = setupApi({
      requests: [
        bulkRequest({
          id: "plain-request-1",
          serviceId: "waec-verification",
          serviceName: "WAEC Verification",
          isBulkJob: false,
          requestType: "service",
          maskedInputs: { candidate: "CA***01" },
        }),
      ],
    });
    vi.spyOn(window, "prompt").mockReturnValue("Verification complete");
    renderQueue();
    await screen.findByText("WAEC Verification");

    expect(screen.queryByText("Bulk job")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Complete" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/staff/queue/plain-request-1/complete",
        { result: { title: "Verification complete", message: "Manual fulfilment completed." } },
        { auth: true },
      );
    });
  });

  it("lets the assigned staff member reveal and copy the full bulk input behind confirmations", async () => {
    const rawInput = "TRACK123456";
    const post = vi.fn(async (endpoint) => {
      if (endpoint === "/staff/queue/bulk-job-1/reveal-input") {
        return {
          success: true,
          inputKey: "trackingId",
          input: rawInput,
          inputs: { trackingId: rawInput },
        };
      }
      if (endpoint === "/staff/queue/bulk-job-1/copy-input") {
        return {
          success: true,
          inputKey: "trackingId",
          input: rawInput,
          inputs: { trackingId: rawInput },
        };
      }
      return { success: true };
    });
    setupApi({ post });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderQueue();
    expect(await screen.findByText("AB***23")).toBeTruthy();
    expect(screen.queryByText(rawInput)).toBeNull();

    // Cancelling sends no reveal request.
    fireEvent.click(screen.getByRole("button", { name: "Reveal input" }));
    let dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Reveal full input" }),
    ).toBeTruthy();
    expect(
      within(dialog).getByText(/recorded in the audit log and rate limited/i),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post).not.toHaveBeenCalled();

    // Confirmed reveal shows the full input on screen only.
    fireEvent.click(screen.getByRole("button", { name: "Reveal input" }));
    dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Reveal input" }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/staff/queue/bulk-job-1/reveal-input",
        {},
        { auth: true },
      );
    });
    const revealed = await screen.findByRole("region", {
      name: "Revealed full input",
    });
    expect(within(revealed).getByText(rawInput)).toBeTruthy();
    expect(within(revealed).getByText("Tracking ID")).toBeTruthy();
    fireEvent.click(
      within(revealed).getByRole("button", { name: "Hide revealed input" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("region", { name: "Revealed full input" }),
      ).toBeNull(),
    );

    // Full copy writes the unmasked input to the clipboard.
    fireEvent.click(screen.getByRole("button", { name: "Copy input" }));
    dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Copy full input" }),
    ).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Copy input" }),
    );
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/staff/queue/bulk-job-1/copy-input",
        {},
        { auth: true },
      );
    });
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(rawInput));
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringMatching(/Full input copied\. Copy action was audited/),
    );
  });

  it("hides input access buttons from unassigned staff, clickable only when assigned or admin", async () => {
    setupApi({
      requests: [
        bulkRequest({
          id: "bulk-unassigned",
          claimedBy: "staff-2",
        }),
        bulkRequest({
          id: "bulk-pending",
          status: "pending",
          claimedBy: null,
        }),
      ],
    });
    renderQueue();
    expect((await screen.findAllByText("Bulk job")).length).toBe(2);
    expect(screen.queryByRole("button", { name: "Reveal input" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy input" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Complete" })).toBeNull();
  });

  it("lets admins reveal inputs on bulk jobs they are not assigned to", async () => {
    const rawNin = "12345678901";
    const post = vi.fn(async () => ({
      success: true,
      inputKey: "nin",
      input: rawNin,
      inputs: { nin: rawNin },
    }));
    setupApi({
      post,
      requests: [
        bulkRequest({
          id: "bulk-val-1",
          serviceId: "nimc-nin-validation",
          serviceName: "NIN Validation",
          claimedBy: "staff-2",
          inputKey: "nin",
          inputMasked: "12*******01",
          maskedInput: "12*******01",
          maskedInputs: { nin: "12*******01" },
        }),
      ],
    });
    state.user = { currentUser: { id: "admin-1", role: "admin" } };
    renderQueue();
    expect(await screen.findByText("NIN Validation")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reveal input" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Reveal input" }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/staff/queue/bulk-val-1/reveal-input",
        {},
        { auth: true },
      );
    });
    const revealed = await screen.findByRole("region", {
      name: "Revealed full input",
    });
    expect(within(revealed).getByText(rawNin)).toBeTruthy();
  });

  it("shows retention messages instead of input buttons and surfaces access errors", async () => {
    const retentionMessage =
      "The tracking ID was redacted by the retention policy and can no longer be revealed.";
    setupApi({
      requests: [
        bulkRequest({
          id: "bulk-redacted",
          inputRedacted: true,
          retentionRedacted: true,
          redactedByRetention: true,
          inputMasked: "[REDACTED]",
          maskedInputs: { trackingId: "[REDACTED]" },
          retention: {
            redacted: true,
            inputRedacted: true,
            resultRedacted: false,
            message: retentionMessage,
          },
        }),
      ],
    });
    renderQueue();
    expect(await screen.findByText(retentionMessage)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reveal input" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy input" })).toBeNull();

    cleanup();
    const errorMessage =
      "The tracking ID was redacted by the retention policy and can no longer be revealed.";
    const post = vi.fn(async () => {
      const error = new Error(errorMessage);
      error.status = 409;
      error.code = "REDACTED_BY_RETENTION";
      throw error;
    });
    setupApi({ post });
    renderQueue();
    await screen.findByText("AB***23");
    fireEvent.click(screen.getByRole("button", { name: "Reveal input" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Reveal input" }));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      errorMessage,
    );
    expect(toast.error).toHaveBeenCalledWith(errorMessage);
  });
});
