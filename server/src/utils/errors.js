export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) =>
  new AppError(400, code, message, details);

export const unauthorized = (code, message) =>
  new AppError(401, code, message);

export const paymentRequired = (code, message) =>
  new AppError(402, code, message);

export const forbidden = (code, message) =>
  new AppError(403, code, message);

export const notFound = (code, message) =>
  new AppError(404, code, message);

export const conflict = (code, message, details) =>
  new AppError(409, code, message, details);

export const gone = (code, message, details) =>
  new AppError(410, code, message, details);

export const unprocessable = (code, message, details) =>
  new AppError(422, code, message, details);

export const isDuplicateKeyError = (error) => {
  if (!error) return false;
  if (error.code === 11000 || error.code === 11001) return true;
  if (
    Array.isArray(error.writeErrors) &&
    error.writeErrors.some(
      (entry) => entry?.code === 11000 || entry?.err?.code === 11000,
    )
  ) {
    return true;
  }
  if (
    Array.isArray(error.result?.writeErrors) &&
    error.result.writeErrors.some((entry) => entry?.code === 11000)
  ) {
    return true;
  }
  return typeof error.message === "string" && error.message.includes("E11000");
};
