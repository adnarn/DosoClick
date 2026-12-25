import { ShieldCheck, Upload } from "lucide-react";

import { isSensitiveField } from "@/utils/mask";

export const optionValue = (option) =>
  typeof option === "string" ? option : option?.value;
export const optionLabel = (option) =>
  typeof option === "string" ? option : option?.label ?? option?.value;

export const programmeFieldId = (idPrefix, key) => `${idPrefix}-${key}`;

/**
 * Shared programme-form field renderer used by both the client submission
 * page and the admin builder preview so previews match what clients see.
 */
export const ProgrammeFormField = ({
  field,
  idPrefix,
  value,
  file,
  error,
  disabled = false,
  onChange,
  onFileChange,
}) => {
  const id = programmeFieldId(idPrefix, field.key);
  const errorKey = `${id}-error`;
  const hasError = Boolean(error);
  const inputClasses =
    "mt-1.5 h-11 w-full rounded-xl border bg-app px-3 text-sm text-ink placeholder:text-muted/70 transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-60";
  const describedBy = hasError ? errorKey : undefined;

  let control;
  if (field.type === "file") {
    const selected = file;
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
          onChange={(event) => onFileChange?.(field, event.target.files?.[0] || null)}
          disabled={disabled}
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
          checked={Boolean(value)}
          onChange={(event) => onChange?.(field, event.target.checked)}
          disabled={disabled}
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
        value={value ?? ""}
        onChange={(event) => onChange?.(field, event.target.value)}
        disabled={disabled}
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
        value={value ?? ""}
        onChange={(event) => onChange?.(field, event.target.value)}
        inputMode={
          field.type === "number" || field.key === "nin"
            ? "numeric"
            : field.type === "phone"
              ? "tel"
              : undefined
        }
        disabled={disabled}
        aria-invalid={hasError || undefined}
        aria-describedby={describedBy}
        className={`${inputClasses} ${hasError ? "border-rose-500" : "border-line"}`}
      />
    );
  }

  return (
    <div>
      {field.type !== "checkbox" && (
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {field.label}
          {field.required && <span className="text-rose-400"> *</span>}
        </label>
      )}
      <div className={field.type === "checkbox" ? "" : "mt-1.5"}>{control}</div>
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
          {error}
        </p>
      )}
    </div>
  );
};

export default ProgrammeFormField;
