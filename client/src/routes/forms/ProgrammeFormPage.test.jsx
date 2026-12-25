import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import ApiContext from "@/contexts/ApiContext";
import ProgrammeFormPage from "@/routes/forms/ProgrammeFormPage";
import { formatNaira } from "@/utils/formatNaira";

const SLUG = "community-support-application";

const makeForm = (overrides = {}) => ({
  id: "form-1",
  slug: SLUG,
  title: "Community Support Application",
  description: "Apply for community support.",
  instructions: "Complete every required field before submitting.",
  price: 2500,
  currency: "NGN",
  status: "open",
  version: 3,
  acceptingSubmissions: true,
  statusMessage: null,
  fields: [
    {
      key: "nin",
      label: "NIN",
      type: "text",
      required: true,
      options: [],
      helpText: "Enter your 11-digit NIN.",
      sensitive: true,
    },
    {
      key: "fullName",
      label: "Full name",
      type: "text",
      required: true,
      options: [],
      helpText: "",
      sensitive: false,
    },
    {
      key: "email",
      label: "Email address",
      type: "email",
      required: true,
      options: [],
      helpText: "",
      sensitive: false,
    },
    {
      key: "phone",
      label: "Phone number",
      type: "phone",
      required: true,
      options: [],
      helpText: "",
      sensitive: false,
    },
    {
      key: "state",
      label: "State",
      type: "select",
      required: true,
      options: ["Lagos", "Abuja"],
      helpText: "",
      sensitive: false,
    },
    {
      key: "consent",
      label: "Consent",
      type: "checkbox",
      required: true,
      options: [],
      helpText: "I confirm the information provided is accurate.",
      sensitive: false,
    },
    {
      key: "passport",
      label: "Passport photograph",
      type: "file",
      required: true,
      options: [],
      helpText: "Upload a PDF, JPG, or PNG (max 5 MB).",
      sensitive: false,
    },
    {
      key: "medical",
      label: "Medical report",
      type: "file",
      required: false,
      options: [],
      helpText: "Optional sensitive document.",
      sensitive: true,
    },
  ],
  ...overrides,
});

const makeApi = ({ form, onPost, submissions = [] } = {}) => {
  const get = vi.fn((path) => {
    if (path === "/wallet") return Promise.resolve({ balance: 50000 });
    if (path === `/forms/${form.slug}`) {
      return Promise.resolve({ success: true, form });
    }
    if (path.startsWith(`/forms/${form.slug}/submissions`)) {
      return Promise.resolve({ success: true, submissions });
    }
    return Promise.resolve({});
  });
  const post = vi.fn(onPost || (() => Promise.resolve({ success: true })));
  return {
    loading: false,
    error: null,
    mockMode: false,
    apiConfigured: true,
    apiBaseUrl: "http://127.0.0.1:4000/api",
    get,
    post,
    put: vi.fn(),
    patch: vi.fn(),
    del: vi.fn(),
    refreshTokens: vi.fn(),
  };
};

const renderPage = (form, apiOverrides = {}) => {
  const api = makeApi({ form, ...apiOverrides });
  const utils = render(
    <ApiContext.Provider value={api}>
      <MemoryRouter initialEntries={[`/forms/${form.slug}`]}>
        <Routes>
          <Route path="/forms/:slug" element={<ProgrammeFormPage />} />
        </Routes>
      </MemoryRouter>
    </ApiContext.Provider>,
  );
  return { api, ...utils };
};

const input = (name) => document.querySelector(`[name="${name}"]`);

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("generic programme form page", () => {
  it("renders fields from the definition and blocks invalid submissions", async () => {
    const form = makeForm();
    const { api } = renderPage(form);

    await screen.findByRole("heading", {
      name: "Community Support Application",
    });
    expect(screen.getByText("Complete every required field before submitting.")).toBeTruthy();
    expect(input("nin")).toBeTruthy();
    expect(input("fullName")).toBeTruthy();
    expect(input("email")).toBeTruthy();
    expect(input("phone")).toBeTruthy();
    expect(input("state")).toBeTruthy();
    expect(input("consent")).toBeTruthy();
    expect(input("passport")).toBeTruthy();
    expect(input("medical")).toBeTruthy();

    fireEvent.change(input("nin"), { target: { value: "123" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to payment" }),
    );

    expect(
      await screen.findByText("Enter a valid 11-digit NIN."),
    ).toBeTruthy();
    expect(screen.getByText("Full name is required.")).toBeTruthy();
    expect(screen.getByText("Consent must be checked.")).toBeTruthy();
    expect(screen.getByText("Passport photograph is required.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("submits multipart data idempotently, masks sensitive values, and refreshes submissions", async () => {
    const form = makeForm();
    const rawNin = "12345678901";
    let capturedBody = null;
    let capturedOptions = null;
    let storedSubmissions = [];

    const api = makeApi({
      form,
      submissions: storedSubmissions,
      onPost: (path, body, options) => {
        capturedBody = body;
        capturedOptions = options;
        const response = {
          success: true,
          requestId: "req-form-1",
          formSlug: form.slug,
          formVersion: form.version,
          form: { slug: form.slug, version: form.version, title: form.title },
          status: "pending",
          amount: 2500,
          currency: "NGN",
          balance: 47500,
          reference: "FORM-MOCK-001",
          maskedInputs: {
            nin: "12*******01",
            fullName: "Ada Lovelace",
            email: "ada@example.com",
            phone: "08012345678",
            state: "Lagos",
            consent: "true",
            passport: "[file uploaded]",
            medical: "[REDACTED]",
          },
          uploads: [
            {
              id: "upload-1",
              fieldKey: "passport",
              mimeType: "image/png",
              size: 1024,
              sensitive: false,
              deleted: false,
              downloadUrl: "/api/forms/uploads/upload-1",
            },
            {
              id: "upload-2",
              fieldKey: "medical",
              mimeType: "application/pdf",
              size: 2048,
              sensitive: true,
              deleted: false,
              downloadUrl: "/api/forms/uploads/upload-2",
            },
          ],
          result: null,
          message: "Request submitted and awaiting staff/admin fulfilment.",
        };
        storedSubmissions = [
          {
            id: "req-form-1",
            reference: "FORM-MOCK-001",
            formSlug: form.slug,
            formVersion: form.version,
            status: "pending",
            maskedInputs: response.maskedInputs,
            message: response.message,
            price: 2500,
            currency: "NGN",
            uploads: response.uploads,
            createdAt: "2026-12-24T10:00:00.000Z",
            updatedAt: "2026-12-24T10:00:00.000Z",
          },
        ];
        return Promise.resolve(response);
      },
    });

    const currentApi = {
      ...api,
      get: vi.fn((path) => {
        if (path === "/wallet") return Promise.resolve({ balance: 50000 });
        if (path === `/forms/${form.slug}`) {
          return Promise.resolve({ success: true, form });
        }
        if (path.startsWith(`/forms/${form.slug}/submissions`)) {
          return Promise.resolve({
            success: true,
            submissions: storedSubmissions,
          });
        }
        return Promise.resolve({});
      }),
    };

    render(
      <ApiContext.Provider value={currentApi}>
        <MemoryRouter initialEntries={[`/forms/${form.slug}`]}>
          <Routes>
            <Route path="/forms/:slug" element={<ProgrammeFormPage />} />
          </Routes>
        </MemoryRouter>
      </ApiContext.Provider>,
    );

    await screen.findByRole("heading", {
      name: "Community Support Application",
    });

    fireEvent.change(input("nin"), { target: { value: rawNin } });
    fireEvent.change(input("fullName"), { target: { value: "Ada Lovelace" } });
    fireEvent.change(input("email"), {
      target: { value: "ada@example.com" },
    });
    fireEvent.change(input("phone"), {
      target: { value: "08012345678" },
    });
    fireEvent.change(input("state"), { target: { value: "Lagos" } });
    fireEvent.click(input("consent"));

    const passport = new File(["fake-png"], "passport.png", {
      type: "image/png",
    });
    const medical = new File(["fake-pdf"], "medical.pdf", {
      type: "application/pdf",
    });
    fireEvent.change(input("passport"), { target: { files: [passport] } });
    fireEvent.change(input("medical"), { target: { files: [medical] } });

    fireEvent.click(
      screen.getByRole("button", { name: "Continue to payment" }),
    );

    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Confirm Community Support Application");
    expect(dialog.textContent).toContain(formatNaira(2500));
    expect(dialog.textContent).toContain("12*******01");
    expect(dialog.textContent).toContain("passport.png");
    expect(dialog.textContent).toContain("[REDACTED]");
    expect(dialog.textContent).not.toContain(rawNin);
    expect(dialog.textContent).not.toContain("medical.pdf");

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Pay & submit" }),
    );

    await waitFor(() => {
      expect(currentApi.post).toHaveBeenCalledTimes(1);
    });
    expect(currentApi.post.mock.calls[0][0]).toBe(
      `/forms/${form.slug}/submissions`,
    );
    expect(capturedOptions.idempotencyKey).toMatch(/^[A-Za-z0-9-]+$/);
    expect(capturedBody).toBeInstanceOf(FormData);
    expect(JSON.parse(capturedBody.get("inputs"))).toEqual({
      nin: rawNin,
      fullName: "Ada Lovelace",
      email: "ada@example.com",
      phone: "08012345678",
      state: "Lagos",
      consent: true,
    });
    expect(capturedBody.get("passport").name).toBe("passport.png");
    expect(capturedBody.get("medical").name).toBe("medical.pdf");

    expect(
      await screen.findByRole("heading", { name: "Application submitted" }),
    ).toBeTruthy();
    expect(document.body.textContent).toContain("12*******01");
    expect(document.body.textContent).toContain("[file uploaded]");
    expect(document.body.textContent).not.toContain(rawNin);
    expect(document.body.textContent).not.toContain("medical.pdf");

    await waitFor(() => {
      expect(
        currentApi.get.mock.calls.some(
          ([path]) =>
            path === `/forms/${form.slug}/submissions?limit=50`,
        ),
      ).toBe(true);
    });
    expect(
      screen.getAllByText("FORM-MOCK-001").length,
    ).toBeGreaterThan(0);
  });

  it("disables a draft form and shows its instructions without allowing submission", async () => {
    const form = makeForm({
      status: "draft",
      acceptingSubmissions: false,
      statusMessage: "This form is not yet open for submissions.",
      instructions:
        "The applicant must attend in person for biometric capture.",
    });
    const { api } = renderPage(form);

    await screen.findByRole("heading", {
      name: "Community Support Application",
    });
    expect(
      screen.getByText(
        "The applicant must attend in person for biometric capture.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText("This form is not yet open for submissions."),
    ).toBeTruthy();
    expect(input("nin").disabled).toBe(true);
    expect(input("consent").disabled).toBe(true);
    expect(input("passport").disabled).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Continue to payment" }),
    ).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });
});
