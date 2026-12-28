export const FORM_STATUSES = ["draft", "open", "closed"];

export const FORM_FIELD_TYPES = [
  "text",
  "number",
  "date",
  "email",
  "phone",
  "select",
  "checkbox",
  "file",
];

export const MAX_FORM_UPLOAD_BYTES = 5 * 1024 * 1024;

export const FORM_UPLOAD_TYPES = {
  ".pdf": {
    normalizedExtension: ".pdf",
    mimeTypes: ["application/pdf"],
    matchesSignature: (buffer) =>
      buffer.length >= 5 &&
      buffer.subarray(0, 5).toString("ascii") === "%PDF-",
  },
  ".jpg": {
    normalizedExtension: ".jpg",
    mimeTypes: ["image/jpeg", "image/pjpeg"],
    matchesSignature: (buffer) =>
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff,
  },
  ".jpeg": {
    normalizedExtension: ".jpg",
    mimeTypes: ["image/jpeg", "image/pjpeg"],
    matchesSignature: (buffer) =>
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff,
  },
  ".png": {
    normalizedExtension: ".png",
    mimeTypes: ["image/png"],
    matchesSignature: (buffer) =>
      buffer.length >= 8 &&
      buffer
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
};

export const NIGERIAN_STATES = [
  "Abia",
  "Adamawa",
  "Akwa Ibom",
  "Anambra",
  "Bauchi",
  "Bayelsa",
  "Benue",
  "Borno",
  "Cross River",
  "Delta",
  "Ebonyi",
  "Edo",
  "Ekiti",
  "Enugu",
  "FCT",
  "Gombe",
  "Imo",
  "Jigawa",
  "Kaduna",
  "Kano",
  "Katsina",
  "Kebbi",
  "Kogi",
  "Kwara",
  "Lagos",
  "Nasarawa",
  "Niger",
  "Ogun",
  "Ondo",
  "Osun",
  "Oyo",
  "Plateau",
  "Rivers",
  "Sokoto",
  "Taraba",
  "Yobe",
  "Zamfara",
];

const field = ({
  key,
  label,
  type = "text",
  required = false,
  options = [],
  helpText = "",
  sensitive = false,
}) => ({
  key,
  label,
  type,
  required,
  options,
  helpText,
  sensitive,
});

export const DEFAULT_NYSC_FORM = {
  slug: "nysc-registration-assistance",
  title: "NYSC Registration Assistance",
  description:
    "Submit your NYSC registration details and supporting documents for review and assistance.",
  instructions:
    "Complete every required field and upload clear supporting documents. The applicant must attend in person for biometric capture. DosaClick staff will contact you with appointment details after reviewing your submission. Fields marked sensitive are encrypted and masked in listings and receipts.",
  turnaroundText:
    "Most applications are reviewed within 24-48 hours. We will contact you to schedule your in-person biometric capture.",
  price: 2500,
  status: "draft",
  version: 1,
  fields: [
    field({
      key: "nin",
      label: "NIN",
      required: true,
      sensitive: true,
      helpText: "Enter your 11-digit National Identification Number.",
    }),
    field({
      key: "fullName",
      label: "Full name",
      required: true,
      helpText: "Enter your full name as it appears on your NYSC documents.",
    }),
    field({
      key: "dateOfBirth",
      label: "Date of birth",
      type: "date",
      required: true,
    }),
    field({
      key: "jambRegNumber",
      label: "JAMB registration number",
      required: true,
    }),
    field({
      key: "matricNumber",
      label: "Matriculation number",
      required: true,
    }),
    field({
      key: "institution",
      label: "Institution",
      required: true,
    }),
    field({
      key: "course",
      label: "Course of study",
      required: true,
    }),
    field({
      key: "qualification",
      label: "Qualification",
      required: true,
      helpText: "For example: B.Sc., HND or ND.",
    }),
    field({
      key: "graduationDate",
      label: "Graduation date",
      type: "date",
      required: true,
    }),
    field({
      key: "email",
      label: "Email address",
      type: "email",
      required: true,
    }),
    field({
      key: "phone",
      label: "Phone number",
      type: "phone",
      required: true,
      helpText: "Enter a Nigerian phone number, e.g. 08012345678.",
    }),
    field({
      key: "stateOfOrigin",
      label: "State of origin",
      type: "select",
      required: true,
      options: NIGERIAN_STATES,
    }),
    field({
      key: "maritalStatus",
      label: "Marital status",
      type: "select",
      required: true,
      options: ["Single", "Married", "Divorced", "Widowed"],
    }),
    field({
      key: "passportPhoto",
      label: "Passport photograph",
      type: "file",
      required: true,
      helpText: "Upload a recent passport photograph (PDF, JPG or PNG, max 5 MB).",
    }),
    field({
      key: "marriageCertificate",
      label: "Marriage certificate",
      type: "file",
      required: false,
      helpText: "Optional. Upload if married (PDF, JPG or PNG, max 5 MB).",
    }),
    field({
      key: "medicalReport",
      label: "Medical report",
      type: "file",
      required: false,
      sensitive: true,
      helpText:
        "Optional. Upload if applicable (PDF, JPG or PNG, max 5 MB). Treated as sensitive.",
    }),
    field({
      key: "consent",
      label: "Consent",
      type: "checkbox",
      required: true,
      helpText:
        "I confirm the information provided is accurate and consent to DosaClick processing this application.",
    }),
  ],
};

export const DEFAULT_FORMS = [DEFAULT_NYSC_FORM];

export const optionValue = (option) =>
  typeof option === "string" ? option : option?.value;
export const optionLabel = (option) =>
  typeof option === "string" ? option : option?.label ?? option?.value;

/**
 * Validate a programme form definition before it is seeded or stored. This is
 * intentionally independent of any future admin builder.
 */
export const validateFormDefinition = (definition) => {
  const errors = [];
  if (!definition || typeof definition !== "object") {
    return ["Form definition must be an object."];
  }
  if (
    typeof definition.slug !== "string" ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(definition.slug)
  ) {
    errors.push("Form slug must use lowercase letters, numbers and hyphens.");
  }
  if (typeof definition.title !== "string" || !definition.title.trim()) {
    errors.push("Form title is required.");
  }
  if (!FORM_STATUSES.includes(definition.status)) {
    errors.push(`Form status must be one of: ${FORM_STATUSES.join(", ")}.`);
  }
  if (
    !Number.isFinite(Number(definition.price)) ||
    Number(definition.price) < 0
  ) {
    errors.push("Form price must be a non-negative number.");
  }
  if (
    !Number.isInteger(Number(definition.version)) ||
    Number(definition.version) < 1
  ) {
    errors.push("Form version must be a positive integer.");
  }
  if (!Array.isArray(definition.fields) || definition.fields.length === 0) {
    errors.push("Form fields must be a non-empty array.");
    return errors;
  }

  const seenKeys = new Set();
  definition.fields.forEach((entry, index) => {
    const prefix = `Field ${index + 1}`;
    if (!entry || typeof entry !== "object") {
      errors.push(`${prefix} must be an object.`);
      return;
    }
    if (
      typeof entry.key !== "string" ||
      !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(entry.key)
    ) {
      errors.push(`${prefix} has an invalid key.`);
    } else if (seenKeys.has(entry.key)) {
      errors.push(`Duplicate field key: ${entry.key}.`);
    } else {
      seenKeys.add(entry.key);
    }
    if (typeof entry.label !== "string" || !entry.label.trim()) {
      errors.push(`${prefix} has no label.`);
    }
    if (!FORM_FIELD_TYPES.includes(entry.type)) {
      errors.push(`${prefix} has an unsupported type.`);
    }
    if (entry.type === "select") {
      const options = Array.isArray(entry.options) ? entry.options : [];
      if (options.length === 0) {
        errors.push(`${prefix} select fields require options.`);
      }
    }
  });

  return errors;
};

export const cloneDefaultForm = (definition) => ({
  ...definition,
  fields: definition.fields.map((entry) => ({
    ...entry,
    options: Array.isArray(entry.options) ? [...entry.options] : [],
  })),
});

const fieldSearchText = (entry) => {
  const label = typeof entry?.label === "string" ? entry.label : "";
  const key = typeof (entry?.key || entry?.name) === "string"
    ? entry.key || entry.name
    : "";
  return [label, key]
    .join(" ")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-]+/g, " ")
    .toLowerCase();
};

const BLOCKED_FIELD_PATTERNS = [
  /\bpassword\b/,
  /\bpasscode\b/,
  /\bpasswd\b/,
  /\bpin\b/,
  /\bcard\b/,
  /\bcardholder\b/,
  /\bcvv\b/,
  /\bcvc\b/,
];

/**
 * Password, PIN and card fields must never be created through the form
 * builder, regardless of the selected field type.
 */
export const isBlockedFormField = (entry) => {
  const text = fieldSearchText(entry);
  return BLOCKED_FIELD_PATTERNS.some((pattern) => pattern.test(text));
};

/**
 * NIN and BVN values are always treated as sensitive regardless of what the
 * builder sends.
 */
export const isAlwaysSensitiveFormField = (entry) => {
  const text = fieldSearchText(entry);
  return (
    /\bnin\b/.test(text) ||
    /\bnational identification number\b/.test(text) ||
    /\bbvn\b/.test(text) ||
    /\bbank verification number\b/.test(text)
  );
};

const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

export const generateFormFieldKey = (label, usedKeys = new Set()) => {
  const normalized = String(label ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim();
  const words = normalized ? normalized.split(/\s+/) : [];
  let base = words
    .map((word, index) =>
      index === 0
        ? word.toLowerCase()
        : `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`,
    )
    .join("");
  if (!base) base = "field";
  if (!/^[A-Za-z]/.test(base)) base = `field${base}`;
  base = base.slice(0, 56);
  if (!KEY_PATTERN.test(base)) base = "field";

  let candidate = base;
  let suffix = 2;
  while (usedKeys.has(candidate)) {
    candidate = `${base}${suffix}`;
    suffix += 1;
  }
  return candidate;
};
