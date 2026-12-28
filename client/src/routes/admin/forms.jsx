import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { toast } from "react-toastify";

import ConfirmModal from "@/components/ConfirmModal";
import { ProgrammeFormField } from "@/components/ProgrammeFormField";
import { useApi } from "@/contexts/ApiContext";
import { formatNaira } from "@/utils/formatNaira";

const FIELD_TYPES = [
  "text",
  "number",
  "date",
  "email",
  "phone",
  "select",
  "checkbox",
  "file",
];

const buttonClass =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";

const emptyField = () => ({
  key: "",
  label: "",
  type: "text",
  required: false,
  helpText: "",
  optionsText: "",
  sensitive: false,
});

const emptyDraft = () => ({
  title: "",
  description: "",
  instructions: "",
  turnaroundText: "",
  price: "0",
  fields: [],
});

const optionText = (option) =>
  typeof option === "string" ? option : option?.value ?? option?.label ?? "";

const formToDraft = (form) => ({
  title: form?.title || "",
  description: form?.description || "",
  instructions: form?.instructions || "",
  turnaroundText: form?.turnaroundText || "",
  price: String(Number(form?.price) || 0),
  fields: (form?.fields || []).map((entry) => ({
    key: entry.key || "",
    label: entry.label || "",
    type: FIELD_TYPES.includes(entry.type) ? entry.type : "text",
    required: Boolean(entry.required),
    helpText: entry.helpText || "",
    optionsText: (Array.isArray(entry.options) ? entry.options : [])
      .map(optionText)
      .join("\n"),
    sensitive: Boolean(entry.sensitive),
  })),
});

const draftToFields = (draft) =>
  (draft.fields || []).map((entry, index) => ({
    key: entry.key || `field${index + 1}`,
    label: entry.label || `Field ${index + 1}`,
    type: entry.type || "text",
    required: Boolean(entry.required),
    helpText: entry.helpText || "",
    options:
      entry.type === "select"
        ? String(entry.optionsText || "")
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
        : [],
    sensitive: Boolean(entry.sensitive),
  }));

const draftToPayload = (draft) => ({
  title: String(draft.title || "").trim(),
  description: String(draft.description || "").trim(),
  instructions: String(draft.instructions || "").trim(),
  turnaroundText: String(draft.turnaroundText || "").trim(),
  price: Number(draft.price) || 0,
  fields: (draft.fields || []).map((entry) => ({
    ...(entry.key ? { key: entry.key } : {}),
    label: String(entry.label || "").trim(),
    type: entry.type,
    required: Boolean(entry.required),
    helpText: String(entry.helpText || "").trim(),
    ...(entry.type === "select"
      ? {
          options: String(entry.optionsText || "")
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean),
        }
      : {}),
    sensitive: Boolean(entry.sensitive),
  })),
});

const statusBadgeClass = (status) => {
  if (status === "open") {
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-400";
  }
  if (status === "closed") {
    return "border-rose-500/30 bg-rose-500/10 text-rose-400";
  }
  return "border-amber-500/30 bg-amber-500/10 text-amber-400";
};

function FormPreview({ form, onClose }) {
  const fields = form?.fields || [];
  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-black/50">
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Form preview"
        className="h-full w-full max-w-2xl overflow-y-auto border-l border-line bg-app p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
              Client preview
            </p>
            <h3 className="mt-1 text-lg font-semibold text-ink">
              {form?.title || "Untitled form"}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close preview"
            onClick={onClose}
            className="rounded-lg p-2 text-muted hover:bg-surface-2"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="rounded-full border border-line bg-surface px-2.5 py-1 font-semibold uppercase">
            {form?.status || "draft"}
          </span>
          <span className="rounded-full border border-line bg-surface px-2.5 py-1">
            Server price: {formatNaira(form?.price)}
          </span>
          <span className="rounded-full border border-line bg-surface px-2.5 py-1">
            Version {form?.version || 1}
          </span>
        </div>

        {form?.description && (
          <p className="mt-3 text-sm text-muted">{form.description}</p>
        )}

        {form?.instructions && (
          <section className="mt-4 rounded-xl border border-accent/25 bg-accent/5 p-4">
            <h4 className="text-sm font-semibold text-ink">Instructions</h4>
            <p className="mt-1 whitespace-pre-line text-sm text-muted">
              {form.instructions}
            </p>
          </section>
        )}

        <div className="mt-5 rounded-2xl border border-line bg-surface p-4 sm:p-5">
          {fields.length === 0 ? (
            <p className="text-sm text-muted">
              No fields yet. Add fields to preview the client form.
            </p>
          ) : (
            <fieldset
              disabled
              className="flex flex-col gap-4 border-0 p-0"
            >
              {fields.map((field) => (
                <ProgrammeFormField
                  key={field.key}
                  field={field}
                  idPrefix="programme-form-preview"
                  value={field.type === "checkbox" ? false : ""}
                  file={null}
                  error={null}
                  disabled
                  onChange={() => {}}
                  onFileChange={() => {}}
                />
              ))}
            </fieldset>
          )}
        </div>

        {form?.turnaroundText && (
          <p className="mt-4 text-xs text-muted">{form.turnaroundText}</p>
        )}
      </section>
    </div>
  );
}

export default function AdminFormsPage() {
  const { get, post, patch, del, mockMode, apiConfigured } = useApi();
  const [forms, setForms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [draft, setDraft] = useState(emptyDraft);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [previewForm, setPreviewForm] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [busyAction, setBusyAction] = useState("");

  const loadForms = useCallback(async () => {
    if (!mockMode && !apiConfigured) {
      setError("API is not configured.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await get("/admin/forms");
      setForms(Array.isArray(response?.forms) ? response.forms : []);
    } catch (loadError) {
      const message = loadError?.message || "Failed to load forms.";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [apiConfigured, get, mockMode]);

  useEffect(() => {
    loadForms();
  }, [loadForms]);

  const editingForm = useMemo(
    () => forms.find((entry) => entry.id === editingId) || null,
    [editingId, forms],
  );

  const startCreate = () => {
    setEditingId("");
    setDraft(emptyDraft());
    setFormError("");
    setActionError("");
    setEditorOpen(true);
    setPreviewForm(null);
  };

  const startEdit = (form) => {
    setEditingId(form.id);
    setDraft(formToDraft(form));
    setFormError("");
    setActionError("");
    setEditorOpen(true);
    setPreviewForm(null);
  };

  const closeEditor = () => {
    if (saving) return;
    setEditorOpen(false);
    setEditingId("");
    setFormError("");
  };

  const updateDraft = (updates) => {
    setDraft((previous) => ({ ...previous, ...updates }));
  };

  const updateField = (index, updates) => {
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, ...updates } : entry,
      ),
    }));
  };

  const addField = () => {
    setDraft((previous) => ({
      ...previous,
      fields: [...previous.fields, emptyField()],
    }));
  };

  const removeField = (index) => {
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.filter((_, entryIndex) => entryIndex !== index),
    }));
  };

  const moveField = (index, direction) => {
    setDraft((previous) => {
      const target = index + direction;
      if (target < 0 || target >= previous.fields.length) return previous;
      const next = [...previous.fields];
      const [entry] = next.splice(index, 1);
      next.splice(target, 0, entry);
      return { ...previous, fields: next };
    });
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setFormError("");
    setActionError("");
    setSaving(true);
    try {
      const payload = draftToPayload(draft);
      const response = editingId
        ? await patch(`/admin/forms/${editingId}`, payload, { auth: true })
        : await post("/admin/forms", payload, { auth: true });
      toast.success(editingId ? "Form updated." : "Form created.");
      setEditorOpen(false);
      setEditingId("");
      await loadForms();
      if (response?.form?.id) {
        setPreviewForm(response.form);
      }
    } catch (saveError) {
      const message = saveError?.message || "Failed to save the form.";
      setFormError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (form) => {
    setBusyAction(`duplicate-${form.id}`);
    setActionError("");
    try {
      await post(`/admin/forms/${form.id}/duplicate`, {}, { auth: true });
      toast.success("Form duplicated as a new draft.");
      await loadForms();
    } catch (duplicateError) {
      const message =
        duplicateError?.message || "Failed to duplicate the form.";
      setActionError(message);
      toast.error(message);
    } finally {
      setBusyAction("");
    }
  };

  const handleStatusToggle = async (form) => {
    const action = form.status === "open" ? "close" : "open";
    setBusyAction(`${action}-${form.id}`);
    setActionError("");
    try {
      const response =
        action === "open"
          ? await post(`/admin/forms/${form.id}/open`, {}, { auth: true })
          : await post(`/admin/forms/${form.id}/close`, {}, { auth: true });
      toast.success(action === "open" ? "Form opened." : "Form closed.");
      setForms((previous) =>
        previous.map((entry) =>
          entry.id === form.id ? response?.form || entry : entry,
        ),
      );
      await loadForms();
    } catch (statusError) {
      const message =
        statusError?.message ||
        (action === "open"
          ? "Failed to open the form."
          : "Failed to close the form.");
      setActionError(message);
      toast.error(message);
    } finally {
      setBusyAction("");
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError("");
    try {
      await del(`/admin/forms/${deleteTarget.id}`, { auth: true });
      toast.success("Form deleted.");
      setDeleteTarget(null);
      await loadForms();
    } catch (deleteError) {
      const message = deleteError?.message || "Failed to delete the form.";
      setActionError(message);
      toast.error(message);
    } finally {
      setDeleting(false);
    }
  };

  const previewDraft = () => {
    const fields = draftToFields(draft);
    setPreviewForm({
      slug: editingForm?.slug || "draft-preview",
      title: String(draft.title || "").trim() || "Untitled form",
      description: String(draft.description || "").trim(),
      instructions: String(draft.instructions || "").trim(),
      turnaroundText: String(draft.turnaroundText || "").trim(),
      price: Number(draft.price) || 0,
      status: editingForm?.status || "draft",
      version: editingForm?.version || 1,
      fields,
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
            Administration
          </span>
          <h2 className="title">Programme forms</h2>
          <p className="text-sm text-muted">
            Create dynamic forms, manage versions, and control when clients can
            submit them.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={loadForms}
            disabled={loading}
            className={`${buttonClass} border border-line bg-surface text-ink`}
          >
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={startCreate}
            className={`${buttonClass} bg-accent text-white`}
          >
            <Plus className="size-4" />
            New form
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400"
        >
          {error}
          <button type="button" onClick={loadForms} className="ml-3 underline">
            Retry
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400"
        >
          {actionError}
        </div>
      )}

      {editorOpen && (
        <form
          onSubmit={handleSave}
          aria-label={editingId ? "Edit form" : "Create form"}
          className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-ink">
                {editingId ? "Edit form" : "Create form"}
              </h3>
              {editingForm?.status && editingForm.status !== "draft" && (
                <p className="mt-1 text-xs text-amber-400">
                  This form is published. Saving creates version{" "}
                  {(Number(editingForm.version) || 1) + 1}; existing
                  submissions keep their original version.
                </p>
              )}
              {!editingId && (
                <p className="mt-1 text-xs text-muted">
                  New forms start as drafts. Field keys are generated by the
                  server and never change.
                </p>
              )}
            </div>
            <button
              type="button"
              aria-label="Close editor"
              onClick={closeEditor}
              disabled={saving}
              className="rounded-lg p-2 text-muted hover:bg-surface-2"
            >
              <X className="size-5" />
            </button>
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-400"
            >
              {formError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">
              Title
              <input
                aria-label="Form title"
                required
                maxLength={160}
                value={draft.title}
                onChange={(event) => updateDraft({ title: event.target.value })}
                className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">
              Description
              <textarea
                aria-label="Form description"
                maxLength={2000}
                value={draft.description}
                onChange={(event) =>
                  updateDraft({ description: event.target.value })
                }
                className="min-h-20 rounded-lg border border-line bg-app p-3 text-sm text-ink"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">
              Instructions
              <textarea
                aria-label="Form instructions"
                maxLength={5000}
                value={draft.instructions}
                onChange={(event) =>
                  updateDraft({ instructions: event.target.value })
                }
                className="min-h-24 rounded-lg border border-line bg-app p-3 text-sm text-ink"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted">
              Price (NGN)
              <input
                aria-label="Form price"
                type="number"
                min="0"
                step="any"
                value={draft.price}
                onChange={(event) => updateDraft({ price: event.target.value })}
                className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted">
              Turnaround text
              <input
                aria-label="Form turnaround text"
                maxLength={1000}
                value={draft.turnaroundText}
                onChange={(event) =>
                  updateDraft({ turnaroundText: event.target.value })
                }
                className="h-10 rounded-lg border border-line bg-app px-3 text-sm text-ink"
              />
            </label>
          </div>

          <div className="border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-semibold text-ink">Fields</h4>
                <p className="text-xs text-muted">
                  Password, PIN, and card fields are blocked. NIN and BVN are
                  always marked sensitive.
                </p>
              </div>
              <button
                type="button"
                onClick={addField}
                className={`${buttonClass} border border-line text-ink`}
              >
                <Plus className="size-4" />
                Add field
              </button>
            </div>

            {draft.fields.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-line p-4 text-sm text-muted">
                No fields yet. You can save a draft, but at least one field is
                required before opening the form.
              </p>
            ) : (
              <div className="mt-3 flex flex-col gap-3">
                {draft.fields.map((entry, index) => {
                  const fieldNumber = index + 1;
                  return (
                    <fieldset
                      key={entry.key || `new-field-${index}`}
                      className="rounded-xl border border-line bg-app p-3"
                    >
                      <legend className="px-1 text-xs font-semibold text-muted">
                        Field {fieldNumber}
                      </legend>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                          Label
                          <input
                            aria-label={`Field ${fieldNumber} label`}
                            required
                            maxLength={160}
                            value={entry.label}
                            onChange={(event) =>
                              updateField(index, { label: event.target.value })
                            }
                            className="h-10 rounded-lg border border-line bg-surface px-3 text-sm text-ink"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                          Type
                          <select
                            aria-label={`Field ${fieldNumber} type`}
                            value={entry.type}
                            onChange={(event) =>
                              updateField(index, { type: event.target.value })
                            }
                            className="h-10 rounded-lg border border-line bg-surface px-3 text-sm text-ink"
                          >
                            {FIELD_TYPES.map((type) => (
                              <option key={type} value={type}>
                                {type}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">
                          Help text
                          <input
                            aria-label={`Field ${fieldNumber} help text`}
                            maxLength={1000}
                            value={entry.helpText}
                            onChange={(event) =>
                              updateField(index, {
                                helpText: event.target.value,
                              })
                            }
                            className="h-10 rounded-lg border border-line bg-surface px-3 text-sm text-ink"
                          />
                        </label>
                        {entry.type === "select" && (
                          <label className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">
                            Options (one per line)
                            <textarea
                              aria-label={`Field ${fieldNumber} options`}
                              value={entry.optionsText}
                              onChange={(event) =>
                                updateField(index, {
                                  optionsText: event.target.value,
                                })
                              }
                              className="min-h-20 rounded-lg border border-line bg-surface p-3 text-sm text-ink"
                            />
                          </label>
                        )}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted">
                        <label className="inline-flex items-center gap-2">
                          <input
                            type="checkbox"
                            aria-label={`Field ${fieldNumber} required`}
                            checked={Boolean(entry.required)}
                            onChange={(event) =>
                              updateField(index, {
                                required: event.target.checked,
                              })
                            }
                            className="size-4 accent-[var(--accent)]"
                          />
                          Required
                        </label>
                        <label className="inline-flex items-center gap-2">
                          <input
                            type="checkbox"
                            aria-label={`Field ${fieldNumber} sensitive`}
                            checked={Boolean(entry.sensitive)}
                            onChange={(event) =>
                              updateField(index, {
                                sensitive: event.target.checked,
                              })
                            }
                            className="size-4 accent-[var(--accent)]"
                          />
                          Sensitive
                        </label>
                        <span className="font-mono text-[11px]">
                          {entry.key
                            ? `Key: ${entry.key}`
                            : "Key generated on save"}
                        </span>
                        <div className="ml-auto flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            aria-label={`Move field ${fieldNumber} up`}
                            onClick={() => moveField(index, -1)}
                            disabled={index === 0}
                            className={`${buttonClass} border border-line text-ink`}
                          >
                            <ArrowUp className="size-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move field ${fieldNumber} down`}
                            onClick={() => moveField(index, 1)}
                            disabled={index === draft.fields.length - 1}
                            className={`${buttonClass} border border-line text-ink`}
                          >
                            <ArrowDown className="size-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove field ${fieldNumber}`}
                            onClick={() => removeField(index)}
                            className={`${buttonClass} border border-rose-500/30 text-rose-400`}
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </div>
                    </fieldset>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
            <button
              type="button"
              onClick={previewDraft}
              className={`${buttonClass} border border-line text-ink`}
            >
              <Eye className="size-4" />
              Preview draft
            </button>
            <button
              type="button"
              onClick={closeEditor}
              disabled={saving}
              className={`${buttonClass} border border-line text-ink`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`${buttonClass} bg-accent text-white`}
            >
              {saving ? "Saving..." : "Save form"}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-surface-2">
            <tr>
              {["Form", "Status", "Price", "Version", "Submissions", "Actions"].map(
                (heading) => (
                  <th
                    key={heading}
                    className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted"
                  >
                    {heading}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  Loading forms...
                </td>
              </tr>
            ) : forms.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  No forms yet.
                </td>
              </tr>
            ) : (
              forms.map((form) => {
                const isOpen = form.status === "open";
                const hasSubmissions = Number(form.submissionCount) > 0;
                const busy = busyAction.endsWith(`-${form.id}`);
                return (
                  <tr key={form.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{form.title}</p>
                      <p className="font-mono text-xs text-muted">
                        {form.slug}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-semibold capitalize ${statusBadgeClass(form.status)}`}
                      >
                        {form.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink">
                      {formatNaira(form.price)}
                    </td>
                    <td className="px-4 py-3 text-ink">v{form.version}</td>
                    <td className="px-4 py-3 text-ink">
                      {Number(form.submissionCount) || 0}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          aria-label={`Edit ${form.title}`}
                          onClick={() => startEdit(form)}
                          className={`${buttonClass} border border-line text-ink`}
                        >
                          <Pencil className="size-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          aria-label={`Preview ${form.title}`}
                          onClick={() => setPreviewForm(form)}
                          className={`${buttonClass} border border-line text-ink`}
                        >
                          <Eye className="size-3.5" />
                          Preview
                        </button>
                        <button
                          type="button"
                          aria-label={`Duplicate ${form.title}`}
                          onClick={() => handleDuplicate(form)}
                          disabled={busy}
                          className={`${buttonClass} border border-line text-ink`}
                        >
                          <Copy className="size-3.5" />
                          Duplicate
                        </button>
                        <button
                          type="button"
                          aria-label={`${isOpen ? "Close" : "Open"} ${form.title}`}
                          onClick={() => handleStatusToggle(form)}
                          disabled={busy}
                          className={`${buttonClass} border ${isOpen ? "border-rose-500/30 text-rose-400" : "border-emerald-500/30 text-emerald-400"}`}
                        >
                          {isOpen ? (
                            <Lock className="size-3.5" />
                          ) : (
                            <Unlock className="size-3.5" />
                          )}
                          {isOpen ? "Close" : "Open"}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${form.title}`}
                          onClick={() => setDeleteTarget(form)}
                          disabled={busy || hasSubmissions}
                          title={
                            hasSubmissions
                              ? "Forms with submissions cannot be deleted. Close the form instead."
                              : undefined
                          }
                          className={`${buttonClass} border border-rose-500/30 text-rose-400`}
                        >
                          <Trash2 className="size-3.5" />
                          Delete
                        </button>
                      </div>
                      {hasSubmissions && (
                        <p className="mt-1 text-[11px] text-muted">
                          Has submissions — close instead of deleting.
                        </p>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {previewForm && (
        <FormPreview
          form={previewForm}
          onClose={() => setPreviewForm(null)}
        />
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.title || "form"}?`}
        message="This permanently removes the form definition. Forms with submissions cannot be deleted."
        confirmLabel="Delete"
        loadingLabel="Deleting..."
        loading={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
      />
    </div>
  );
}
