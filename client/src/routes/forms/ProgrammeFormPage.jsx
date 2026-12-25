import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Loader2,
  Lock,
  ShieldCheck,
  Upload,
  Wallet as WalletIcon,
} from "lucide-react";

import { useApi } from "@/contexts/ApiContext";
import ConfirmModal from "@/components/ConfirmModal";
import { WALLET_UPDATED_EVENT } from "@/components/WalletBalance";
import { formatNaira } from "@/utils/formatNaira";
import { isSensitiveField, maskSensitiveValue } from "@/utils/mask";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_UPLOAD_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];

const optionValue = (option) =>
  typeof option === "string" ? option : option?.value;
const optionLabel = (option) =>
  typeof option === "string" ? option : option?.label ?? option?.value;

const createIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `form-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

const emitWalletUpdated = () => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(WALLET_UPDATED_EVENT));
  }
};

const getInitialValues = (fields = []) =>
  (fields || []).reduce((accumulator, field) => {
    accumulator[field.key] = field.type === "checkbox" ? false : "";
    return accumulator;
  }, {});

const getInitialFiles = (fields = []) =>
  (fields || []).reduce((accumulator, field) => {
    if (field.type === "file") accumulator[field.key] = null;
    return accumulator;
  }, {});

const fieldId = (slug, key) => `programme-form-${slug}-${key}`;

const getFileExtension = (name) => {
  const value = String(name || "");
  const dot = value.lastIndexOf(".");
  return dot >= 0 ? value.slice(dot).toLowerCase() : "";
};

const isValidDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
};

const validateForm = (fields, values, files) => {
  const errors = {};

  (fields || []).forEach((field) => {
    if (field.type === "file") {
      const file = files[field.key];
      if (!file) {
        if (field.required) errors[field.key] = `${field.label} is required.`;
        return;
      }
      const extension = getFileExtension(file.name);
      if (!ALLOWED_UPLOAD_EXTENSIONS.includes(extension)) {
        errors[field.key] = `${field.label}: only PDF, JPG, and PNG files are allowed.`;
        return;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        errors[field.key] = `${field.label}: files must be 5 MB or smaller.`;
      } else if (file.size === 0) {
        errors[field.key] = `${field.label}: upload a non-empty file.`;
      }
      return;
    }

    if (field.type === "checkbox") {
      if (field.required && !values[field.key]) {
        errors[field.key] = `${field.label} must be checked.`;
      }
      return;
    }

    const value = String(values[field.key] ?? "").trim();
    if (!value) {
      if (field.required) errors[field.key] = `${field.label} is required.`;
      return;
    }

    if (field.key === "nin" && !/^\d{11}$/.test(value)) {
      errors[field.key] = "Enter a valid 11-digit NIN.";
      return;
    }
    if (
      field.type === "email" &&
      (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) || value.length > 254)
    ) {
      errors[field.key] = "Enter a valid email address.";
      return;
    }
    if (
      field.type === "phone" &&
      !/^(?:\+234|0)[789][01]\d{8}$/.test(value)
    ) {
      errors[field.key] =
        "Enter a valid Nigerian phone number (e.g. 08012345678).";
      return;
    }
    if (field.type === "date" && !isValidDate(value)) {
      errors[field.key] = `Enter a valid date for ${field.label}.`;
      return;
    }
    if (field.type === "number" && !Number.isFinite(Number(value))) {
      errors[field.key] = `Enter a valid number for ${field.label}.`;
      return;
    }
    if (
      field.type === "select" &&
      !(field.options || []).some(
        (option) => String(optionValue(option)) === value,
      )
    ) {
      errors[field.key] = `Select a valid option for ${field.label}.`;
    }
  });

  return errors;
};

const ProgrammeFormPage = () => {
  const { slug } = useParams();
  const { get, post } = useApi();

  const [form, setForm] = useState(null);
  const [loadingForm, setLoadingForm] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [values, setValues] = useState({});
  const [files, setFiles] = useState({});
  const [errors, setErrors] = useState({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [result, setResult] = useState(null);
  const [walletBalance, setWalletBalance] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [submissionsError, setSubmissionsError] = useState("");
  const inFlightRef = useRef(false);
  const idempotencyKeyRef = useRef(null);

  const fields = useMemo(() => form?.fields || [], [form?.fields]);
  const isOpen =
    form !== null &&
    form.status === "open" &&
    form.acceptingSubmissions !== false;
  const displayPrice = Number(form?.price) || 0;

  const loadSubmissions = useCallback(async () => {
    if (!slug) return;
    setLoadingSubmissions(true);
    setSubmissionsError("");
    try {
      const data = await get(
        `/forms/${encodeURIComponent(slug)}/submissions?limit=50`,
      );
      setSubmissions(Array.isArray(data?.submissions) ? data.submissions : []);
    } catch (error) {
      setSubmissionsError(
        error?.message || "Failed to load your submissions.",
      );
    } finally {
      setLoadingSubmissions(false);
    }
  }, [get, slug]);

  useEffect(() => {
    let active = true;
    setLoadingForm(true);
    setLoadError("");
    setForm(null);
    setResult(null);
    setSubmitError(null);
    setConfirmOpen(false);
    inFlightRef.current = false;
    idempotencyKeyRef.current = null;

    const load = async () => {
      try {
        const data = await get(`/forms/${encodeURIComponent(slug)}`);
        if (!active) return;
        const loadedForm = data?.form || data;
        if (!loadedForm || !Array.isArray(loadedForm.fields)) {
          throw new Error("This form could not be loaded.");
        }
        setForm(loadedForm);
        setValues(getInitialValues(loadedForm.fields));
        setFiles(getInitialFiles(loadedForm.fields));
        setErrors({});
      } catch (error) {
        if (!active) return;
        setLoadError(error?.message || "Failed to load this form.");
      } finally {
        if (active) setLoadingForm(false);
      }
    };

    load();

    get("/wallet")
      .then((data) => {
        if (active && data?.balance !== undefined) {
          setWalletBalance(Number(data.balance));
        }
      })
      .catch(() => {});
    loadSubmissions();

    return () => {
      active = false;
    };
  }, [get, loadSubmissions, slug]);

  const handleValueChange = (field, value) => {
    if (values[field.key] !== value) {
      idempotencyKeyRef.current = null;
    }
    setValues((previous) => ({ ...previous, [field.key]: value }));
    setErrors((previous) => {
      if (!previous[field.key]) return previous;
      const next = { ...previous };
      delete next[field.key];
      return next;
    });
  };

  const handleFileChange = (field, file) => {
    idempotencyKeyRef.current = null;
    setFiles((previous) => ({ ...previous, [field.key]: file || null }));
    setErrors((previous) => {
      if (!previous[field.key]) return previous;
      const next = { ...previous };
      delete next[field.key];
      return next;
    });
  };

  if (loadingForm) {
    return (
      <div
        role="status"
        className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-6 text-sm text-muted"
      >
        <Loader2 className="size-4 animate-spin" />
        Loading form...
      </div>
    );
  }

  if (loadError || !form) {
    return (
      <div className="flex flex-col gap-5">
        <section
          role="alert"
          className="rounded-2xl border border-rose-500/30 bg-surface p-5 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-rose-500/10 text-rose-400">
              <AlertTriangle size={22} />
            </span>
            <div>
              <p className="font-semibold text-ink">Form unavailable</p>
              <p className="mt-1 text-sm text-muted">
                {loadError || "This form could not be found."}
              </p>
            </div>
          </div>
        </section>
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-2 text-sm font-medium text-accent transition-colors hover:text-accent/80"
        >
          <ArrowLeft size={16} />
          Back to dashboard
        </Link>
      </div>
    );
  }

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!isOpen || submitting || inFlightRef.current) return;
    setSubmitError(null);
    const nextErrors = validateForm(fields, values, files);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setConfirmOpen(true);
  };

  const handleConfirm = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setSubmitting(true);
    setSubmitError(null);

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createIdempotencyKey();
    }
    const idempotencyKey = idempotencyKeyRef.current;

    const payload = new FormData();
    const inputValues = {};
    fields.forEach((field) => {
      if (field.type === "file") return;
      inputValues[field.key] =
        field.type === "checkbox" ? Boolean(values[field.key]) : values[field.key];
    });
    payload.append("inputs", JSON.stringify(inputValues));
    fields.forEach((field) => {
      if (field.type !== "file") return;
      const file = files[field.key];
      if (file) payload.append(field.key, file, file.name);
    });

    try {
      const response = await post(
        `/forms/${encodeURIComponent(slug)}/submissions`,
        payload,
        { idempotencyKey },
      );

      if (response?.balance !== undefined) {
        setWalletBalance(Number(response.balance));
      }
      emitWalletUpdated();

      if (response?.success === false) {
        setSubmitError({
          title: "Submission failed",
          message:
            response?.error?.message ||
            response?.message ||
            "Your form could not be submitted.",
        });
        setConfirmOpen(false);
        return;
      }

      idempotencyKeyRef.current = null;
      setResult({
        ...response,
        title: "Application submitted",
        status: response?.status || "pending",
        maskedInputs: response?.maskedInputs || {},
        uploads: Array.isArray(response?.uploads) ? response.uploads : [],
        formTitle: response?.form?.title || form.title,
      });
      setValues(getInitialValues(fields));
      setFiles(getInitialFiles(fields));
      setErrors({});
      setConfirmOpen(false);
      loadSubmissions();
    } catch (error) {
      const status = error?.status ?? 0;
      const code = error?.code || "";
      const details = error?.details || error?.data?.error?.details;
      if (confirmationNeedsReset(code)) {
        idempotencyKeyRef.current = null;
      }
      if (details?.fields && typeof details.fields === "object") {
        setErrors((previous) => ({ ...previous, ...details.fields }));
      }
      if (status === 402 || code === "INSUFFICIENT_BALANCE") {
        setSubmitError({
          kind: "insufficient_balance",
          title: "Insufficient wallet balance",
          message:
            error?.message ||
            "Fund your wallet before submitting this application.",
        });
      } else if (status === 422 || code === "VALIDATION_ERROR") {
        setSubmitError({
          kind: "validation",
          title: "Please check your details",
          message: error?.message || "Please check the submitted details.",
        });
      } else if (status === 403) {
        setSubmitError({
          kind: "forbidden",
          title: "Submission not allowed",
          message:
            error?.message ||
            "You do not have permission to submit this form.",
        });
      } else {
        setSubmitError({
          title: "Submission failed",
          message:
            error?.message ||
            "Something went wrong. You can safely retry without being charged twice.",
        });
      }
      setConfirmOpen(false);
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const confirmationNeedsReset = (code) =>
    ["VALIDATION_ERROR", "FORM_NOT_OPEN", "FORBIDDEN"].includes(code);

  const renderField = (field) => {
    const id = fieldId(form.slug, field.key);
    const errorKey = `${id}-error`;
    const hasError = Boolean(errors[field.key]);
    const inputClasses =
      "mt-1.5 h-11 w-full rounded-xl border bg-app px-3 text-sm text-ink placeholder:text-muted/70 transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-60";
    const describedBy = hasError ? errorKey : undefined;

    let control;
    if (field.type === "file") {
      const selected = files[field.key];
      control = (
        <div>
          <label
            htmlFor={id}
            className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line bg-app px-3 py-2.5 text-sm text-muted transition-colors hover:border-accent hover:text-ink"
          >
            <Upload size={16} className="shrink-0 text-accent" />
            <span className="truncate">
              {selected
                ? field.sensitive
                  ? "Sensitive file selected"
                  : selected.name
                : "Choose a PDF, JPG, or PNG (max 5 MB)"}
            </span>
          </label>
          <input
            id={id}
            name={field.key}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            onChange={(event) =>
              handleFileChange(field, event.target.files?.[0] || null)
            }
            disabled={submitting || !isOpen}
            aria-invalid={hasError || undefined}
            aria-describedby={describedBy}
            className="sr-only"
          />
        </div>
      );
    } else if (field.type === "checkbox") {
      control = (
        <div className="flex items-start gap-2 rounded-xl border border-line bg-app p-3">
          <input
            id={id}
            name={field.key}
            type="checkbox"
            checked={Boolean(values[field.key])}
            onChange={(event) =>
              handleValueChange(field, event.target.checked)
            }
            disabled={submitting || !isOpen}
            aria-invalid={hasError || undefined}
            aria-describedby={describedBy}
            className="mt-0.5 size-4 rounded border-line accent-[var(--accent)]"
          />
          <label htmlFor={id} className="text-sm text-ink">
            {field.label}
            {field.required && <span className="text-rose-400"> *</span>}
          </label>
        </div>
      );
    } else if (field.type === "select") {
      control = (
        <select
          id={id}
          name={field.key}
          value={values[field.key] ?? ""}
          onChange={(event) => handleValueChange(field, event.target.value)}
          disabled={submitting || !isOpen}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          className={`${inputClasses} ${hasError ? "border-rose-500" : "border-line"}`}
        >
          <option value="">Select {field.label.toLowerCase()}</option>
          {(field.options || []).map((option) => (
            <option key={optionValue(option)} value={optionValue(option)}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
      );
    } else {
      const inputType =
        field.type === "phone"
          ? "tel"
          : ["email", "number", "date"].includes(field.type)
            ? field.type
            : "text";
      control = (
        <input
          id={id}
          name={field.key}
          type={inputType}
          value={values[field.key] ?? ""}
          onChange={(event) => handleValueChange(field, event.target.value)}
          inputMode={
            field.type === "number" || field.key === "nin"
              ? "numeric"
              : field.type === "phone"
                ? "tel"
                : undefined
          }
          disabled={submitting || !isOpen}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          className={`${inputClasses} ${hasError ? "border-rose-500" : "border-line"}`}
        />
      );
    }

    return (
      <div key={field.key}>
        {field.type !== "checkbox" && (
          <label htmlFor={id} className="text-sm font-medium text-ink">
            {field.label}
            {field.required && <span className="text-rose-400"> *</span>}
          </label>
        )}
        <div className={field.type === "checkbox" ? "" : "mt-1.5"}>
          {control}
        </div>
        {field.helpText && (
          <p className="mt-1 text-xs text-muted">{field.helpText}</p>
        )}
        {isSensitiveField({ ...field, name: field.key }) && (
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
            <ShieldCheck size={13} className="shrink-0 text-accent" />
            {field.type === "file"
              ? "Sensitive document: encrypted, private and masked in lists."
              : "Encrypted at rest and masked in lists and receipts."}
          </p>
        )}
        {hasError && (
          <p
            id={errorKey}
            role="alert"
            className="mt-1 text-xs font-medium text-rose-400"
          >
            {errors[field.key]}
          </p>
        )}
      </div>
    );
  };

  const renderMaskedValue = (field, value) => {
    if (field.type === "checkbox") return value ? "Yes" : "No";
    if (field.type === "file") return value || "Uploaded";
    if (field.sensitive) {
      return maskSensitiveValue({ ...field, name: field.key }, value);
    }
    return String(value ?? "");
  };

  const isPendingResult = String(result?.status || "").toLowerCase() === "pending";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
          Programme application
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="title">{form.title}</h1>
          <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            {form.status}
          </span>
        </div>
        {form.description && (
          <p className="text-sm text-muted">{form.description}</p>
        )}
      </div>

      {form.instructions && (
        <section className="rounded-2xl border border-accent/25 bg-accent/5 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <FileText size={18} className="mt-0.5 shrink-0 text-accent" />
            <div>
              <h2 className="text-sm font-semibold text-ink">Instructions</h2>
              <p className="mt-1 whitespace-pre-line text-sm text-muted">
                {form.instructions}
              </p>
            </div>
          </div>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {result ? (
            <section
              aria-labelledby="form-result-heading"
              className={
                isPendingResult
                  ? "rounded-2xl border border-amber-500/30 bg-surface p-5 sm:p-6"
                  : "rounded-2xl border border-emerald-500/30 bg-surface p-5 sm:p-6"
              }
            >
              <div className="flex items-start gap-3">
                <span
                  className={
                    isPendingResult
                      ? "grid size-11 shrink-0 place-items-center rounded-xl bg-amber-500/10 text-amber-500"
                      : "grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-500/10 text-emerald-500"
                  }
                >
                  {isPendingResult ? (
                    <Clock size={22} />
                  ) : (
                    <CheckCircle2 size={22} />
                  )}
                </span>
                <div>
                  <h2
                    id="form-result-heading"
                    className="text-lg font-semibold text-ink"
                  >
                    {result.title || "Application submitted"}
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    {result.message ||
                      "Your application has been submitted and is awaiting review."}
                  </p>
                </div>
              </div>

              <dl className="mt-5 grid gap-2 text-sm sm:grid-cols-2">
                <div className="rounded-xl border border-line bg-app p-3">
                  <dt className="text-xs text-muted">Reference</dt>
                  <dd className="mt-0.5 break-all font-medium text-ink">
                    {result.reference || "—"}
                  </dd>
                </div>
                <div className="rounded-xl border border-line bg-app p-3">
                  <dt className="text-xs text-muted">Status</dt>
                  <dd className="mt-0.5 font-medium capitalize text-ink">
                    {isPendingResult
                      ? "Pending - awaiting staff review"
                      : String(result.status || "submitted").replace(/_/g, " ")}
                  </dd>
                </div>
                <div className="rounded-xl border border-line bg-app p-3">
                  <dt className="text-xs text-muted">Amount charged</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {formatNaira(
                      result.amount !== undefined
                        ? Number(result.amount)
                        : displayPrice,
                    )}
                  </dd>
                </div>
                <div className="rounded-xl border border-line bg-app p-3">
                  <dt className="text-xs text-muted">Form version</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    v{result.formVersion || form.version}
                  </dd>
                </div>
              </dl>

              {result.maskedInputs &&
                Object.keys(result.maskedInputs).length > 0 && (
                  <div className="mt-4 rounded-xl border border-line bg-app p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                      Submitted (sensitive values masked)
                    </p>
                    <dl className="mt-2 space-y-1.5">
                      {fields
                        .filter(
                          (field) => result.maskedInputs[field.key] !== undefined,
                        )
                        .map((field) => (
                          <div
                            key={field.key}
                            className="flex justify-between gap-4 text-xs"
                          >
                            <dt className="text-muted">{field.label}</dt>
                            <dd className="break-all text-right font-medium text-ink">
                              {result.maskedInputs[field.key]}
                            </dd>
                          </div>
                        ))}
                    </dl>
                  </div>
                )}

              {Array.isArray(result.uploads) && result.uploads.length > 0 && (
                <div className="mt-4 rounded-xl border border-line bg-app p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                    Private uploads
                  </p>
                  <ul className="mt-2 space-y-2">
                    {result.uploads.map((upload) => (
                      <li
                        key={upload.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-muted">
                          {upload.fieldKey}
                          {upload.sensitive ? " (sensitive)" : ""}
                        </span>
                        {upload.downloadUrl && !upload.deleted ? (
                          <a
                            href={upload.downloadUrl}
                            className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                          >
                            <Download size={13} />
                            Download
                          </a>
                        ) : (
                          <span className="text-muted">Unavailable</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-5 flex flex-wrap gap-3">
                {isOpen && (
                  <button
                    type="button"
                    onClick={() => setResult(null)}
                    className="inline-flex h-10 items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent/90"
                  >
                    Submit another application
                  </button>
                )}
                <Link
                  to="/"
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-line px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2"
                >
                  Back to dashboard
                </Link>
              </div>
            </section>
          ) : (
            <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
              {!isOpen && (
                <div
                  role="status"
                  className="mb-5 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200"
                >
                  <Lock className="mt-0.5 size-4 shrink-0 text-amber-400" />
                  <div>
                    <p className="font-semibold text-ink">
                      This form is not accepting submissions
                    </p>
                    <p className="mt-1 text-muted">
                      {form.statusMessage ||
                        (form.status === "draft"
                          ? "This form is not yet open for submissions."
                          : "This form is closed for submissions.")}
                    </p>
                  </div>
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="mb-5 flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-400"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <div className="space-y-1">
                    <p className="font-semibold text-rose-300">
                      {submitError.title}
                    </p>
                    <p>{submitError.message}</p>
                    {submitError.kind === "insufficient_balance" && (
                      <Link
                        to="/wallet"
                        className="inline-flex pt-1 text-xs font-semibold text-accent underline-offset-2 hover:underline"
                      >
                        Go to wallet →
                      </Link>
                    )}
                  </div>
                </div>
              )}

              <form
                onSubmit={handleSubmit}
                noValidate
                aria-busy={submitting || undefined}
                className="flex flex-col gap-4"
              >
                <fieldset
                  disabled={!isOpen || submitting}
                  className="flex flex-col gap-4 border-0 p-0"
                >
                  {fields.map(renderField)}
                </fieldset>

                {isOpen && (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-white transition-colors hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="size-4 animate-spin" />}
                    {displayPrice > 0
                      ? "Continue to payment"
                      : "Submit application"}
                  </button>
                )}
              </form>
            </section>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <div className="rounded-2xl border border-line bg-surface p-5">
            <div className="flex items-center gap-2 text-muted">
              <WalletIcon size={16} />
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em]">
                Wallet &amp; price
              </p>
            </div>
            <p className="mt-3 text-xs text-muted">Application fee</p>
            <p className="text-2xl font-bold text-ink">
              {formatNaira(displayPrice)}
            </p>
            <div className="mt-4 border-t border-line pt-3">
              <p className="text-xs text-muted">Wallet balance</p>
              <p className="text-sm font-semibold text-ink">
                {walletBalance === null
                  ? "Loading..."
                  : formatNaira(walletBalance)}
              </p>
            </div>
            <p className="mt-3 text-xs text-muted">
              Form version {form.version}. The server validates every field and
              charges the stored form price.
            </p>
          </div>

          <Link
            to="/"
            className="inline-flex w-fit items-center gap-2 text-sm font-medium text-accent transition-colors hover:text-accent/80"
          >
            <ArrowLeft size={16} />
            Back to dashboard
          </Link>
        </aside>
      </div>

      <section
        aria-labelledby="form-submissions-heading"
        className="overflow-hidden rounded-2xl border border-line bg-surface"
      >
        <div className="border-b border-line p-4 sm:px-5">
          <h2
            id="form-submissions-heading"
            className="font-semibold text-ink"
          >
            Your submissions
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Sensitive values are encrypted and masked in this list and in
            receipts.
          </p>
        </div>
        {loadingSubmissions ? (
          <div
            role="status"
            className="flex items-center gap-2 p-5 text-sm text-muted"
          >
            <Loader2 className="size-4 animate-spin" />
            Loading submissions...
          </div>
        ) : submissionsError ? (
          <p role="alert" className="p-5 text-sm text-rose-400">
            {submissionsError}
          </p>
        ) : submissions.length === 0 ? (
          <p className="p-5 text-sm text-muted">No submissions yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {submissions.map((submission) => (
              <li key={submission.id} className="p-4 sm:px-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="break-all text-sm font-medium text-ink">
                      {submission.reference || "Pending reference"}
                    </p>
                    <p className="text-xs text-muted">
                      {submission.createdAt
                        ? new Date(submission.createdAt).toLocaleString()
                        : "—"}{" "}
                      · v{submission.formVersion ?? form.version}
                    </p>
                  </div>
                  <span className="rounded-full border border-line bg-app px-2.5 py-1 text-[11px] font-semibold capitalize text-ink">
                    {String(submission.status || "pending").replace(/_/g, " ")}
                  </span>
                </div>
                {submission.maskedInputs && (
                  <dl className="mt-3 grid gap-1 text-xs sm:grid-cols-2">
                    {fields
                      .filter(
                        (field) =>
                          submission.maskedInputs[field.key] !== undefined,
                      )
                      .map((field) => (
                        <div
                          key={field.key}
                          className="flex justify-between gap-3"
                        >
                          <dt className="text-muted">{field.label}</dt>
                          <dd className="break-all text-right font-medium text-ink">
                            {submission.maskedInputs[field.key]}
                          </dd>
                        </div>
                      ))}
                  </dl>
                )}
                {Array.isArray(submission.uploads) &&
                  submission.uploads.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {submission.uploads.map((upload) =>
                        upload.downloadUrl && !upload.deleted ? (
                          <a
                            key={upload.id}
                            href={upload.downloadUrl}
                            className="inline-flex items-center gap-1 rounded-lg border border-line bg-app px-2.5 py-1 text-xs font-medium text-accent hover:underline"
                          >
                            <Download size={12} />
                            {upload.fieldKey}
                          </a>
                        ) : (
                          <span
                            key={upload.id}
                            className="rounded-lg border border-line bg-app px-2.5 py-1 text-xs text-muted"
                          >
                            {upload.fieldKey} unavailable
                          </span>
                        ),
                      )}
                    </div>
                  )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmModal
        open={confirmOpen}
        title={`Confirm ${form.title}`}
        tone="primary"
        confirmLabel={displayPrice > 0 ? "Pay & submit" : "Submit application"}
        loadingLabel="Submitting..."
        loading={submitting}
        onCancel={() => {
          if (!submitting) setConfirmOpen(false);
        }}
        onConfirm={handleConfirm}
        message={
          <div className="space-y-3">
            <p>
              Review your application before submitting it. The amount below is
              the server-stored form price.
            </p>
            <div className="space-y-1 rounded-xl border border-line bg-surface-2 p-3 text-sm">
              <div className="flex justify-between gap-4">
                <span>Form</span>
                <span className="text-right font-medium text-ink">
                  {form.title}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span>Version</span>
                <span className="font-medium text-ink">v{form.version}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span>Price</span>
                <span className="font-semibold text-ink">
                  {formatNaira(displayPrice)}
                </span>
              </div>
              {walletBalance !== null && (
                <div className="flex justify-between gap-4">
                  <span>Wallet balance</span>
                  <span className="text-ink">
                    {formatNaira(walletBalance)}
                  </span>
                </div>
              )}
            </div>
            <dl className="space-y-1 text-xs">
              {fields.map((field) => {
                if (field.type === "file") {
                  const file = files[field.key];
                  if (!file) return null;
                  return (
                    <div
                      key={field.key}
                      className="flex justify-between gap-4"
                    >
                      <dt>{field.label}</dt>
                      <dd className="text-right font-medium text-ink">
                        {field.sensitive ? "[REDACTED]" : file.name}
                      </dd>
                    </div>
                  );
                }
                const value = values[field.key];
                if (
                  value === "" ||
                  value === undefined ||
                  value === null ||
                  (field.type === "checkbox" && !value)
                ) {
                  return null;
                }
                return (
                  <div
                    key={field.key}
                    className="flex justify-between gap-4"
                  >
                    <dt>{field.label}</dt>
                    <dd className="break-all text-right font-medium text-ink">
                      {renderMaskedValue(field, value)}
                    </dd>
                  </div>
                );
              })}
            </dl>
            <p className="text-xs text-muted">
              Sensitive values are encrypted at rest and masked in lists,
              receipts and notifications.
            </p>
          </div>
        }
      />
    </div>
  );
};

export default ProgrammeFormPage;
