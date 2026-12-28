import { AppError, isDuplicateKeyError } from "../utils/errors.js";

export const createErrorHandler = ({ logger }) => (error, req, res, next) => {
  if (res.headersSent) return next(error);

  if (error instanceof AppError) {
    if (error.status >= 500) {
      logger.error("Request failed", {
        method: req.method,
        path: req.path,
        code: error.code,
        error,
      });
    }
    return res.status(error.status).json({
      success: false,
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    });
  }

  if (error?.type === "entity.parse.failed" || error instanceof SyntaxError) {
    return res.status(400).json({
      success: false,
      error: { code: "INVALID_JSON", message: "Request body is not valid JSON." },
    });
  }

  if (isDuplicateKeyError(error)) {
    return res.status(409).json({
      success: false,
      error: { code: "CONFLICT", message: "The request conflicts with existing data." },
    });
  }

  logger.error("Unhandled request error", {
    method: req.method,
    path: req.path,
    error,
  });

  return res.status(500).json({
    success: false,
    error: { code: "INTERNAL_ERROR", message: "Something went wrong." },
  });
};
