import {
  PROVIDER_ACTIONS,
  PROVIDER_METHODS,
  createProviderAdapter,
  resolveProviderMethod,
} from "./base.js";
import mockAdapter from "./mockAdapter.js";
import { unconfiguredImplementations } from "./unconfiguredAdapter.js";

/**
 * Provider settings read only from environment variables. Real adapters are
 * not implemented yet; `.env.example` contains placeholders only.
 * Never log these values.
 */
export const getProviderEnvConfig = (env = process.env) => ({
  identity: {
    baseUrl: env.IDENTITY_PROVIDER_BASE_URL || "",
    apiKey: env.IDENTITY_PROVIDER_API_KEY || "",
  },
  exams: {
    baseUrl: env.EXAMS_PROVIDER_BASE_URL || "",
    apiKey: env.EXAMS_PROVIDER_API_KEY || "",
  },
  data: {
    baseUrl: env.DATA_PROVIDER_BASE_URL || "",
    apiKey: env.DATA_PROVIDER_API_KEY || "",
  },
  nimc: {
    baseUrl: env.NIMC_PROVIDER_BASE_URL || "",
    apiKey: env.NIMC_PROVIDER_API_KEY || "",
  },
});

const unconfiguredAdapter = createProviderAdapter(unconfiguredImplementations);

export const getProviderAdapter = ({
  mode = "mock",
  adapterOverride,
} = {}) => {
  if (adapterOverride) return adapterOverride;
  if (mode === "mock") return mockAdapter;
  return unconfiguredAdapter;
};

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
  resolveProviderMethod,
};
