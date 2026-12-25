import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import AdminRequestsPage from "./requests";

const state = vi.hoisted(() => ({
  api: null,
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/contexts/ApiContext", () => ({
  useApi: () => state.api,
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: state.success,
    error: state.error,
  },
}));

const staff = {
  id: "staff-1",
  name: "Staff Member",
  email: "staff@example.test",
  role: "staff",
};

const makeRequest = (status = "processing") => ({
  id: "request-1",
  reference: "REF-1001",
  serviceName: "NIN Verification",
  userName: "Test User",
  userEmail: "user@example.test",
  status,
  maskedInputs: { nin: "12*******01" },
  price: 5000,
  assignedTo: { id: staff.id, name: staff.name, email: staff.email },
  message: null,
  refundReference: null,
  pendingTooLong: false,
  createdAt: "2026-01-05T09:00:00.000Z",
  updatedAt: "2026-01-05T09:00:00.000Z",
});

const renderPage = (request = makeRequest(), { post = vi.fn() } = {}) => {
  const get = vi.fn(async (path) => {
    if (path.startsWith("/admin/requests?")) {
      return {
        requests: [request],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      };
    }
    if (path === `/admin/requests/${request.id}`) {
      return { request, timeline: [] };
    }
    if (path === "/admin/users?limit=100&role=staff") {
      return { users: [staff] };
    }
    if (path === `/staff/queue/${request.id}/inputs`) {
      return { inputs: { nin: "FULL-INPUT-VALUE" } };
    }
    throw new Error(`Unexpected API endpoint: ${path}`);
  });
  state.api = { get, post, apiConfigured: true, mockMode: false };
  render(
    <MemoryRouter>
      <AdminRequestsPage />
    </MemoryRouter>,
  );
  return { get, post };
};

const openDetails = async (reference = "REF-1001") => {
  fireEvent.click(await screen.findByRole("row", { name: new RegExp(reference) }));
  return screen.findByRole("dialog", { name: "Request details" });
};

afterEach(() => {
  vi.clearAllMocks();
  state.api = null;
});

describe("admin service requests page", () => {
  it("renders requests and sends filters, search, and pagination to the list endpoint", async () => {
    const { get } = renderPage(makeRequest("pending"));

    expect(await screen.findByText("REF-1001")).toBeTruthy();
    expect(screen.getByText("NIN Verification")).toBeTruthy();
    expect(screen.getByText("user@example.test")).toBeTruthy();
    expect(get).toHaveBeenCalledWith(
      expect.stringContaining("/admin/requests?page=1&limit=10"),
    );

    fireEvent.change(screen.getByLabelText("Filter by service"), {
      target: { value: "nimc-nin-personalization" },
    });
    fireEvent.change(screen.getByLabelText("Filter by status"), {
      target: { value: "pending" },
    });
    fireEvent.change(screen.getByLabelText("Filter from date"), {
      target: { value: "2026-01-01" },
    });
    fireEvent.change(screen.getByLabelText("Filter to date"), {
      target: { value: "2026-01-31" },
    });
    fireEvent.change(screen.getByLabelText("Search reference or user email"), {
      target: { value: "user@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Search requests" }));

    await waitFor(() => {
      const requestPaths = get.mock.calls
        .map(([path]) => path)
        .filter((path) => path.startsWith("/admin/requests?"));
      expect(requestPaths.some((path) => path.includes("service=nimc-nin-personalization"))).toBe(true);
      expect(requestPaths.some((path) => path.includes("status=pending"))).toBe(true);
      expect(requestPaths.some((path) => path.includes("from=2026-01-01"))).toBe(true);
      expect(requestPaths.some((path) => path.includes("to=2026-01-31"))).toBe(true);
      expect(requestPaths.some((path) => path.includes("search=user%40example.test"))).toBe(true);
    });
  });

  it.each([
    ["pending", ["Start processing"], ["Assign to staff", "Mark completed", "Mark failed & refund", "Refund only"]],
    ["processing", ["Assign to staff", "Mark completed", "Mark failed & refund"], ["Start processing", "Refund only"]],
    ["completed", ["Refund only"], ["Start processing", "Assign to staff", "Mark completed", "Mark failed & refund"]],
    ["rejected", [], ["Start processing", "Assign to staff", "Mark completed", "Mark failed & refund", "Refund only"]],
    ["refunded", [], ["Start processing", "Assign to staff", "Mark completed", "Mark failed & refund", "Refund only"]],
    ["cancelled", [], ["Start processing", "Assign to staff", "Mark completed", "Mark failed & refund", "Refund only"]],
  ])("shows only status-valid actions for %s requests", async (status, visible, hidden) => {
    renderPage(makeRequest(status));
    await openDetails();

    expect(screen.getByRole("button", { name: "View full inputs" })).toBeTruthy();
    visible.forEach((label) => {
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
    });
    hidden.forEach((label) => {
      expect(screen.queryByRole("button", { name: label })).toBeNull();
    });
  });

  it("requires a reason and confirms the amount before marking a request failed and refunding", async () => {
    const post = vi.fn().mockResolvedValue({ success: true });
    const { get } = renderPage(makeRequest("processing"), { post });
    await openDetails();

    fireEvent.click(screen.getByRole("button", { name: "Mark failed & refund" }));
    const confirmation = await screen.findByRole("dialog", {
      name: "Mark failed and refund confirmation",
    });
    expect(confirmation.textContent).toContain("5,000");
    const confirmButton = screen.getByRole("button", {
      name: "Confirm mark failed & refund",
    });
    expect(confirmButton.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Failure reason"), {
      target: { value: "Duplicate request" },
    });
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/staff/queue/request-1/reject",
        { reason: "Duplicate request" },
        { auth: true },
      );
      expect(state.success).toHaveBeenCalledWith(
        "Request marked failed and refunded.",
      );
    });
    await waitFor(() => {
      expect(
        get.mock.calls.filter(([path]) => path === "/admin/requests/request-1").length,
      ).toBeGreaterThan(1);
    });
  });

  it("shows the service checklist and fills the failure reason from its preset", async () => {
    const request = {
      ...makeRequest("processing"),
      serviceId: "waec-result-check",
      serviceName: "Result Check",
    };
    renderPage(request);
    await openDetails();

    expect(screen.getByRole("region", { name: "Admin checklist" })).toBeTruthy();
    expect(
      screen.getByText("Check the result on the official portal."),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Mark failed & refund" }));
    const preset = await screen.findByLabelText("Failure reason preset");
    fireEvent.change(preset, { target: { value: "Incorrect exam number" } });
    expect(screen.getByLabelText("Failure reason").value).toBe(
      "Incorrect exam number",
    );
  });

  it("requires a reason before refunding a completed request", async () => {
    const post = vi.fn().mockResolvedValue({ success: true });
    renderPage(makeRequest("completed"), { post });
    await openDetails();

    fireEvent.click(screen.getByRole("button", { name: "Refund only" }));
    const confirmButton = await screen.findByRole("button", {
      name: "Confirm refund",
    });
    expect(screen.getByRole("dialog", { name: "Refund confirmation" }).textContent).toContain("5,000");
    expect(confirmButton.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Refund reason"), {
      target: { value: "Approved refund" },
    });
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/service-requests/request-1/refund",
        { reason: "Approved refund" },
        { auth: true },
      );
    });
  });

  it("uploads a selected result file with the completion note", async () => {
    const post = vi.fn().mockResolvedValue({ success: true });
    renderPage(makeRequest("processing"), { post });
    await openDetails();

    fireEvent.click(screen.getByRole("button", { name: "Mark completed" }));
    fireEvent.change(screen.getByLabelText("Completion note"), {
      target: { value: "The result is ready." },
    });
    const file = new File(["%PDF-1.7"], "result.pdf", {
      type: "application/pdf",
    });
    fireEvent.change(screen.getByLabelText("Completion attachment"), {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit completion" }));

    await waitFor(() => {
      const [path, body, options] = post.mock.calls.find(([endpoint]) =>
        endpoint.endsWith("/complete"),
      );
      expect(path).toBe("/staff/queue/request-1/complete");
      expect(body).toBeInstanceOf(FormData);
      expect(JSON.parse(body.get("result"))).toEqual({
        title: "Completed",
        message: "The result is ready.",
      });
      expect(body.get("file").name).toBe("result.pdf");
      expect(options).toEqual({ auth: true });
    });
  });

  it("requires explicit confirmation before requesting full inputs", async () => {
    const { get } = renderPage(makeRequest("completed"));
    await openDetails();

    fireEvent.click(screen.getByRole("button", { name: "View full inputs" }));
    expect(
      await screen.findByText(/this access is recorded in the audit log/i),
    ).toBeTruthy();
    expect(
      get.mock.calls.some(([path]) => path === "/staff/queue/request-1/inputs"),
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Confirm and view inputs" }));

    expect(await screen.findByText("FULL-INPUT-VALUE")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/staff/queue/request-1/inputs");
  });

  it("shows labelled form fields and uploaded files and logs full input views", async () => {
    const request = {
      ...makeRequest("processing"),
      serviceId: "form:community-grant",
      serviceName: "Community Support Grant",
      formSlug: "community-grant",
      formTitle: "Community Support Grant",
      formVersion: 2,
      maskedInputs: {
        applicantName: "Ada Lovelace",
        nin: "12*******01",
        supportingDocument: "[file uploaded]",
      },
      form: {
        slug: "community-grant",
        title: "Community Support Grant",
        version: 2,
        fields: [
          {
            key: "applicantName",
            label: "Applicant legal name",
            type: "text",
            sensitive: false,
          },
          {
            key: "nin",
            label: "NIN",
            type: "text",
            sensitive: true,
          },
          {
            key: "supportingDocument",
            label: "Supporting document",
            type: "file",
            sensitive: false,
          },
        ],
        uploads: [
          {
            id: "upload-1",
            fieldKey: "supportingDocument",
            mimeType: "application/pdf",
            size: 128,
            sensitive: false,
            deleted: false,
            createdAt: "2026-01-05T09:05:00.000Z",
            downloadUrl: "/api/forms/uploads/abc123",
          },
        ],
      },
      uploads: [
        {
          id: "upload-1",
          fieldKey: "supportingDocument",
          mimeType: "application/pdf",
          size: 128,
          sensitive: false,
          deleted: false,
          createdAt: "2026-01-05T09:05:00.000Z",
          downloadUrl: "/api/forms/uploads/abc123",
        },
      ],
    };
    const { get } = renderPage(request);
    await openDetails();

    const section = await screen.findByRole("region", {
      name: "Submitted form fields",
    });
    expect(within(section).getByText("Applicant legal name")).toBeTruthy();
    expect(within(section).getByText("Ada Lovelace")).toBeTruthy();
    expect(within(section).getByText("NIN")).toBeTruthy();
    expect(within(section).getByText("Sensitive")).toBeTruthy();
    expect(within(section).getByText("Supporting document")).toBeTruthy();
    expect(
      within(section)
        .getByRole("link", { name: "Download file" })
        .getAttribute("href"),
    ).toBe("/api/forms/uploads/abc123");
    expect(section.textContent).not.toContain("FULL-INPUT-VALUE");

    fireEvent.click(screen.getByRole("button", { name: "View full inputs" }));
    expect(
      await screen.findByText(/this access is recorded in the audit log/i),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm and view inputs" }),
    );
    const fullInputs = await screen.findByRole("region", {
      name: "Full request inputs",
    });
    expect(within(fullInputs).getByText("NIN")).toBeTruthy();
    expect(within(fullInputs).getByText("FULL-INPUT-VALUE")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/staff/queue/request-1/inputs");
  });

  it("shows the server error message when an action is refused", async () => {
    const post = vi.fn().mockRejectedValue(new Error("Request is no longer pending."));
    renderPage(makeRequest("pending"), { post });
    await openDetails();
    fireEvent.click(screen.getByRole("button", { name: "Start processing" }));

    await waitFor(() => {
      expect(state.error).toHaveBeenCalledWith("Request is no longer pending.");
    });
  });
});
