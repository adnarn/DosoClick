import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import AdminFormsPage from "./forms";
import { formatNaira } from "@/utils/formatNaira";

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

const makeForm = (overrides = {}) => ({
  id: "form-1",
  slug: "community-grant",
  title: "Community Grant",
  description: "Apply for the community grant.",
  instructions: "Answer every question.",
  turnaroundText: "Reviewed within three working days.",
  price: 2500,
  currency: "NGN",
  status: "open",
  version: 3,
  submissionCount: 7,
  fields: [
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
      key: "nin",
      label: "NIN",
      type: "text",
      required: true,
      options: [],
      helpText: "",
      sensitive: true,
    },
  ],
  ...overrides,
});

const setupApi = (initialForms = []) => {
  let forms = initialForms.map((form) => ({ ...form }));
  const get = vi.fn(async (path) => {
    if (path === "/admin/forms") {
      return { success: true, forms: forms.map((form) => ({ ...form })) };
    }
    throw new Error(`Unexpected GET ${path}`);
  });
  const post = vi.fn(async (path, body) => {
    if (path === "/admin/forms") {
      const created = makeForm({
        id: `form-${forms.length + 10}`,
        slug: "new-programme-form",
        title: body.title,
        description: body.description,
        instructions: body.instructions,
        turnaroundText: body.turnaroundText,
        price: body.price,
        status: "draft",
        version: 1,
        submissionCount: 0,
        fields: body.fields.map((entry, index) => ({
          ...entry,
          key: `generated${index + 1}`,
        })),
      });
      forms = [...forms, created];
      return { success: true, form: created };
    }
    if (path.endsWith("/duplicate")) {
      return { success: true, form: makeForm({ id: "form-copy", status: "draft" }) };
    }
    const actionMatch = path.match(/^\/admin\/forms\/([^/]+)\/(open|close)$/);
    if (actionMatch) {
      const status = actionMatch[2] === "open" ? "open" : "closed";
      forms = forms.map((form) =>
        form.id === actionMatch[1] ? { ...form, status } : form,
      );
      return {
        success: true,
        form: forms.find((form) => form.id === actionMatch[1]),
      };
    }
    throw new Error(`Unexpected POST ${path} ${JSON.stringify(body)}`);
  });
  const patch = vi.fn(async (path, body) => {
    const id = path.split("/").pop();
    let updated = null;
    forms = forms.map((form) => {
      if (form.id !== id) return form;
      updated = {
        ...form,
        ...body,
        version:
          form.status === "draft"
            ? form.version
            : (Number(form.version) || 1) + 1,
      };
      return updated;
    });
    return { success: true, form: updated };
  });
  const del = vi.fn(async (path) => {
    const id = path.split("/").pop();
    forms = forms.filter((form) => form.id !== id);
    return { success: true, id, deleted: true };
  });
  state.api = {
    get,
    post,
    patch,
    del,
    mockMode: false,
    apiConfigured: true,
  };
  return { get, post, patch, del };
};

afterEach(() => {
  vi.clearAllMocks();
  state.api = null;
});

const renderPage = (forms = []) => {
  const api = setupApi(forms);
  render(
    <MemoryRouter>
      <AdminFormsPage />
    </MemoryRouter>,
  );
  return api;
};

describe("admin programme forms page", () => {
  it("lists form status, price, version and submission counts and previews with the shared renderer", async () => {
    renderPage([makeForm()]);

    expect(await screen.findByText("Community Grant")).toBeTruthy();
    expect(screen.getByText(formatNaira(2500))).toBeTruthy();
    expect(screen.getByText("v3")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    expect(screen.getByText("community-grant")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Preview Community Grant" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Form preview" });
    expect(within(dialog).getByText("Community Grant")).toBeTruthy();
    expect(within(dialog).getByText("Answer every question.")).toBeTruthy();
    const fullName = within(dialog).getByLabelText("Full name *");
    expect(fullName.disabled).toBe(true);
    expect(within(dialog).getByText("NIN")).toBeTruthy();
    expect(
      within(dialog).getByText(
        "Encrypted at rest and masked in lists and receipts.",
      ),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Close preview" }));
    expect(
      screen.queryByRole("dialog", { name: "Form preview" }),
    ).toBeNull();
  });

  it("builds a new form with reordered fields, draft preview, and a clean save payload", async () => {
    const { post } = renderPage([]);

    expect(await screen.findByText("No forms yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New form" }));

    fireEvent.change(screen.getByLabelText("Form title"), {
      target: { value: "New Programme Form" },
    });
    fireEvent.change(screen.getByLabelText("Form description"), {
      target: { value: "A description." },
    });
    fireEvent.change(screen.getByLabelText("Form instructions"), {
      target: { value: "Read carefully." },
    });
    fireEvent.change(screen.getByLabelText("Form price"), {
      target: { value: "1500" },
    });
    fireEvent.change(screen.getByLabelText("Form turnaround text"), {
      target: { value: "Two days." },
    });

    fireEvent.click(screen.getByRole("button", { name: "Add field" }));
    fireEvent.change(screen.getByLabelText("Field 1 label"), {
      target: { value: "Full name" },
    });
    fireEvent.click(screen.getByLabelText("Field 1 required"));

    fireEvent.click(screen.getByRole("button", { name: "Add field" }));
    fireEvent.change(screen.getByLabelText("Field 2 label"), {
      target: { value: "State" },
    });
    fireEvent.change(screen.getByLabelText("Field 2 type"), {
      target: { value: "select" },
    });
    fireEvent.change(screen.getByLabelText("Field 2 options"), {
      target: { value: "Lagos\nAbuja" },
    });
    fireEvent.change(screen.getByLabelText("Field 2 help text"), {
      target: { value: "Pick your state of residence." },
    });

    fireEvent.click(screen.getByRole("button", { name: "Add field" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove field 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Move field 2 up" }));

    fireEvent.click(screen.getByRole("button", { name: "Preview draft" }));
    const dialog = await screen.findByRole("dialog", { name: "Form preview" });
    expect(
      within(dialog).getByRole("heading", { name: "New Programme Form" }),
    ).toBeTruthy();
    expect(within(dialog).getByLabelText("State")).toBeTruthy();
    expect(within(dialog).getByLabelText("Full name *")).toBeTruthy();
    expect(within(dialog).getByLabelText("State").disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close preview" }));

    fireEvent.click(screen.getByRole("button", { name: "Save form" }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/forms",
        {
          title: "New Programme Form",
          description: "A description.",
          instructions: "Read carefully.",
          turnaroundText: "Two days.",
          price: 1500,
          fields: [
            {
              label: "State",
              type: "select",
              required: false,
              helpText: "Pick your state of residence.",
              options: ["Lagos", "Abuja"],
              sensitive: false,
            },
            {
              label: "Full name",
              type: "text",
              required: true,
              helpText: "",
              sensitive: false,
            },
          ],
        },
        { auth: true },
      );
    });
    await waitFor(() => {
      expect(state.success).toHaveBeenCalledWith("Form created.");
    });
    const savedPreview = await screen.findByRole("dialog", {
      name: "Form preview",
    });
    fireEvent.click(
      within(savedPreview).getByRole("button", { name: "Close preview" }),
    );
    expect(await screen.findByText("New Programme Form")).toBeTruthy();
  });

  it("preserves field keys when editing published forms and supports duplicate, open, close, and delete protection", async () => {
    const draft = makeForm({
      id: "form-2",
      slug: "draft-grant",
      title: "Draft Grant",
      status: "draft",
      version: 1,
      submissionCount: 0,
      fields: [
        {
          key: "applicantName",
          label: "Applicant name",
          type: "text",
          required: true,
          options: [],
          helpText: "",
          sensitive: false,
        },
      ],
    });
    const { post, patch, del } = renderPage([makeForm(), draft]);

    expect(await screen.findByText("Community Grant")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Delete Community Grant" }).disabled,
    ).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Delete Draft Grant" }).disabled,
    ).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Edit Community Grant" }));
    expect(screen.getByText("Key: fullName")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Form price"), {
      target: { value: "4000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save form" }));

    await waitFor(() => {
      expect(patch).toHaveBeenCalledWith(
        "/admin/forms/form-1",
        expect.objectContaining({
          price: 4000,
          fields: expect.arrayContaining([
            expect.objectContaining({
              key: "fullName",
              label: "Full name",
            }),
            expect.objectContaining({ key: "nin", label: "NIN" }),
          ]),
        }),
        { auth: true },
      );
    });

    const savedPreview = await screen.findByRole("dialog", {
      name: "Form preview",
    });
    fireEvent.click(
      within(savedPreview).getByRole("button", { name: "Close preview" }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Duplicate Community Grant" }),
    );
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/forms/form-1/duplicate",
        {},
        { auth: true },
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Open Draft Grant" }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/forms/form-2/open",
        {},
        { auth: true },
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Close Community Grant" }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        "/admin/forms/form-1/close",
        {},
        { auth: true },
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Delete Draft Grant" }));
    const confirm = await screen.findByRole("dialog");
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
    await waitFor(() => {
      expect(del).toHaveBeenCalledWith("/admin/forms/form-2", { auth: true });
    });
  });
});
