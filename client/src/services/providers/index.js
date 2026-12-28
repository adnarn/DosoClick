import {
  PROVIDER_ACTIONS,
  PROVIDER_METHODS,
  createProviderAdapter,
  hasProviderAdapter,
  resolveProviderMethod,
} from "./base";
import mockAdapter from "./mockAdapter";
import { unconfiguredImplementations } from "./unconfiguredAdapter";

/**
 * Environment-driven provider settings (placeholder example values live in
 * client/.env.example). Nothing here is logged or hardcoded to a real service.
 */
export const providerConfig = {
  identity: {
    baseUrl: import.meta.env.VITE_PROVIDER_IDENTITY_BASE_URL || "",
    apiKey: import.meta.env.VITE_PROVIDER_IDENTITY_API_KEY || "",
  },
  exams: {
    baseUrl: import.meta.env.VITE_PROVIDER_EXAMS_BASE_URL || "",
    apiKey: import.meta.env.VITE_PROVIDER_EXAMS_API_KEY || "",
  },
  data: {
    baseUrl: import.meta.env.VITE_PROVIDER_DATA_BASE_URL || "",
    apiKey: import.meta.env.VITE_PROVIDER_DATA_API_KEY || "",
  },
  nimc: {
    baseUrl: import.meta.env.VITE_PROVIDER_NIMC_BASE_URL || "",
    apiKey: import.meta.env.VITE_PROVIDER_NIMC_API_KEY || "",
  },
};

const unconfiguredAdapter = createProviderAdapter(unconfiguredImplementations);

export const getProviderAdapter = ({ mockMode = true } = {}) =>
  mockMode ? mockAdapter : unconfiguredAdapter;

export const executeProviderOperation = async (
  providerKey,
  values,
  options = {},
) => {
  const method = resolveProviderMethod(providerKey);
  if (!method) {
    throw new Error(`Unknown provider key: ${providerKey}`);
  }

  const adapter = getProviderAdapter(options);
  const operation = adapter[method];
  if (typeof operation !== "function") {
    throw new Error(`Provider method not found: ${method}`);
  }

  return operation(values);
};

export {
  PROVIDER_ACTIONS,
  PROVIDER_METHODS,
  hasProviderAdapter,
  resolveProviderMethod,
};
