import { PROVIDER_METHODS } from "./base";

/**
 * Placeholder adapter used when mock mode is off until real provider adapters
 * are added. Every method rejects with a clear configuration error and never
 * makes a network request.
 */
const notConfigured = (method) => async () => {
  throw new Error(
    `Provider method "${method}" is not configured yet. Add a real provider adapter or enable mock mode with VITE_USE_MOCK=true.`,
  );
};

export const unconfiguredImplementations = Object.fromEntries(
  PROVIDER_METHODS.map((method) => [method, notConfigured(method)]),
);
