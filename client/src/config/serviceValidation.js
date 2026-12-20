const CURRENT_YEAR = new Date().getFullYear();

export const fieldValidators = {
  nin: (value) => /^\d{11}$/.test(value),
  bvn: (value) => /^\d{11}$/.test(value),
  phone: (value) => /^(?:\+234|0)[789][01]\d{8}$/.test(value),
  examNumber: (value) => /^[A-Za-z0-9/-]{4,20}$/.test(value),
  year: (value) => {
    if (!/^\d{4}$/.test(value)) return false;
    const year = Number(value);
    return year >= 1980 && year <= CURRENT_YEAR + 1;
  },
  token: (value) => /^[A-Za-z0-9-]{4,40}$/.test(value),
  name: (value) => /^[A-Za-z][A-Za-z\s'-]{1,79}$/.test(value),
  dob: (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return false;
    const year = date.getUTCFullYear();
    if (year < 1900) return false;
    return date.getTime() <= Date.now();
  },
  choice: (value, field) => {
    if (!Array.isArray(field?.options)) return false;
    return field.options.some((option) => {
      const optionValue =
        typeof option === "string" ? option : option?.value;
      return optionValue === value;
    });
  },
};

export const validationMessages = {
  nin: "Enter a valid 11-digit NIN.",
  bvn: "Enter a valid 11-digit BVN.",
  phone: "Enter a valid Nigerian phone number (e.g. 08012345678).",
  examNumber: "Enter a valid exam number (4-20 letters, numbers, / or -).",
  year: `Enter a valid 4-digit year between 1980 and ${CURRENT_YEAR + 1}.`,
  token: "Enter a valid code (4-40 letters, numbers or -).",
  name: "Enter a valid name (2-80 letters).",
  dob: "Enter a valid date of birth.",
  choice: "Select one of the available options.",
};

export const normalizeFieldValue = (value) =>
  value === undefined || value === null ? "" : String(value).trim();

export const validateField = (field, rawValue) => {
  if (!field) return "";
  const value = normalizeFieldValue(rawValue);

  if (!value) {
    return field.required === false ? "" : `${field.label} is required.`;
  }

  const validator = fieldValidators[field.validation];
  if (!validator) return "";

  return validator(value, field)
    ? ""
    : validationMessages[field.validation] ||
        `Enter a valid ${field.label.toLowerCase()}.`;
};

export const validateServiceInputs = (inputs = [], values = {}) => {
  const errors = {};

  (inputs || []).forEach((field) => {
    const message = validateField(field, values?.[field.name]);
    if (message) errors[field.name] = message;
  });

  return errors;
};

export const hasValidationErrors = (errors) =>
  Boolean(errors && Object.keys(errors).length > 0);
