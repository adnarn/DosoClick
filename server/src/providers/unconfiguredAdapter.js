import { AppError } from "../utils/errors.js";
import { PROVIDER_METHODS } from "./base.js";

/**
 * Placeholder adapter used when real providers are not configured. Fails
 * clearly with a configuration error; never makes a network request.
 */
const notConfigured = (method) => async () => {
  throw new AppError(
    503,
    "PROVIDER_NOT_CONFIGURED",
    `Provider method "${method}" is not configured. Set PROVIDER_MODE=mock for preview or configure a real provider adapter.`,
  );
};

export const unconfiguredImplementations = Object.fromEntries(
  PROVIDER_METHODS.map((method) => [method, notConfigured(method)]),
);
