import { badRequest } from "../utils/errors.js";

const safeIssueMessage = (issue) => {
  switch (issue.code) {
    case "invalid_type":
      return issue.received === "undefined"
        ? "This field is required."
        : "Invalid value type.";
    case "invalid_enum_value":
      return `Must be one of: ${(issue.options || []).join(", ")}.`;
    case "invalid_string":
      return "Invalid format.";
    case "too_small":
      return issue.type === "string"
        ? `Must be at least ${issue.minimum} characters.`
        : `Must be at least ${issue.minimum}.`;
    case "too_big":
      return issue.type === "string"
        ? `Must be at most ${issue.maximum} characters.`
        : `Must be at most ${issue.maximum}.`;
    case "unrecognized_keys":
      return "Unexpected fields are not allowed.";
    default:
      return issue.message && !/received/i.test(issue.message)
        ? issue.message
        : "Invalid value.";
  }
};

export const validateBody = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) {
    const fields = {};
    result.error.issues.forEach((issue) => {
      const key = issue.path.join(".") || "body";
      if (!fields[key]) fields[key] = safeIssueMessage(issue);
    });
    return next(
      badRequest("VALIDATION_ERROR", "Please check the submitted details.", {
        fields,
      }),
    );
  }
  req.body = result.data;
  return next();
};
