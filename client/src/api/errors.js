export class ApiError extends Error {
  constructor({
    status = 0,
    code = "REQUEST_FAILED",
    message = "Request failed.",
    details,
    data,
  } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.data = data;
  }
}

export const isApiError = (error) => error instanceof ApiError;
