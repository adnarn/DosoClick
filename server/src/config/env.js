import { z } from "zod";

const secret = (name) =>
  z
    .string({
      required_error: `${name} is required.`,
      invalid_type_error: `${name} must be a string.`,
    })
    .min(32, `${name} must be at least 32 characters.`);

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(0).max(65535).default(4000),
  UPLOAD_DIR: z.string().optional(),
  TRUST_PROXY: z.string().optional(),
  MONGODB_URI: z
    .string()
    .min(1, "MONGODB_URI is required.")
    .default("mongodb://127.0.0.1:27017/dosaclick"),
  MONGODB_DB_NAME: z.string().min(1).optional(),
  JWT_ACCESS_SECRET: secret("JWT_ACCESS_SECRET"),
  JWT_REFRESH_SECRET: secret("JWT_REFRESH_SECRET"),
  ACCESS_TOKEN_TTL: z.string().min(2).default("15m"),
  REFRESH_TOKEN_TTL: z.string().min(2).default("7d"),
  PENDING_ALERT_HOURS: z.coerce.number().int().min(1).default(24),
  SENSITIVE_INPUT_RETENTION_DAYS: z.coerce.number().int().min(1).default(3),
  UPLOAD_RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
  PIN_RETENTION_DAYS: z.coerce.number().int().min(1).default(90),
  PIN_STOCK_LOW_THRESHOLD: z.coerce.number().int().min(0).default(5),
  IDENTIFIER_HASH_SECRET: secret("IDENTIFIER_HASH_SECRET"),
  FIELD_ENCRYPTION_KEY: z.string().optional(),
  MONNIFY_API_KEY: z.string().optional(),
  MONNIFY_SECRET_KEY: z.string().optional(),
  MONNIFY_CONTRACT_CODE: z.string().optional(),
  MONNIFY_BASE_URL: z
    .string()
    .url()
    .default("https://sandbox.monnify.com"),
  EMAIL_PROVIDER: z.enum(["console", "resend"]).default("console"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  APP_URL: z.string().optional(),
  BRAND_NAME: z.string().optional(),
  FUNDING_FEE_NAIRA: z.coerce.number().int().min(0).default(0),
  // Comma-separated list of NIMC service ids made available by the server.
  // Unlisted NIMC services stay locked for every client.
  ENABLED_NIMC_SERVICES: z.string().optional(),
  PROVIDER_MODE: z.enum(["mock", "unconfigured"]).default("mock"),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),
  SENSITIVE_ACCESS_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),
  CORS_ORIGINS: z.string().optional(),
  LOG_LEVEL: z
    .enum(["debug", "info", "warn", "error", "silent"])
    .default("info"),
});

const formatIssues = (issues) =>
  issues.map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`);

const parseTrustProxy = (value, nodeEnv) => {
  const raw = String(value ?? "").trim();
  if (!raw) return nodeEnv === "production" ? 1 : false;
  const lower = raw.toLowerCase();
  if (lower === "false" || lower === "0") return false;
  if (lower === "true") return true;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
};

/**
 * Load and validate server configuration from environment variables.
 * Never include raw environment values in errors.
 */
export const loadConfig = (env = process.env) => {
  const parsed = rawEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      `Invalid environment configuration: ${formatIssues(parsed.error.issues).join(
        "; ",
      )}`,
    );
  }

  const data = parsed.data;
  if (data.NODE_ENV === "production" && !data.FIELD_ENCRYPTION_KEY) {
    throw new Error(
      "Invalid environment configuration: FIELD_ENCRYPTION_KEY is required in production.",
    );
  }
  if (
    data.FIELD_ENCRYPTION_KEY !== undefined &&
    Buffer.byteLength(data.FIELD_ENCRYPTION_KEY, "utf8") !== 32
  ) {
    throw new Error(
      "Invalid environment configuration: FIELD_ENCRYPTION_KEY must be exactly 32 bytes.",
    );
  }
  const monnifyCredentials = [
    data.MONNIFY_API_KEY,
    data.MONNIFY_SECRET_KEY,
    data.MONNIFY_CONTRACT_CODE,
  ];
  if (
    monnifyCredentials.some(Boolean) &&
    !monnifyCredentials.every(Boolean)
  ) {
    throw new Error(
      "Invalid environment configuration: MONNIFY_API_KEY, MONNIFY_SECRET_KEY, and MONNIFY_CONTRACT_CODE must be configured together.",
    );
  }
  const monnifyBaseUrl = new URL(data.MONNIFY_BASE_URL);
  if (
    monnifyBaseUrl.protocol !== "https:" ||
    !["sandbox.monnify.com", "api.monnify.com"].includes(
      monnifyBaseUrl.hostname,
    ) ||
    monnifyBaseUrl.pathname !== "/" ||
    monnifyBaseUrl.search ||
    monnifyBaseUrl.hash
  ) {
    throw new Error(
      "Invalid environment configuration: MONNIFY_BASE_URL must be the Monnify sandbox or live API host.",
    );
  }

  const emailProvider = data.EMAIL_PROVIDER;
  const resendApiKey = data.RESEND_API_KEY?.trim() || undefined;
  const emailFrom = data.EMAIL_FROM?.trim() || undefined;
  const rawAppUrl = data.APP_URL?.trim() || undefined;
  if (data.NODE_ENV === "production" && emailProvider === "console") {
    throw new Error(
      "Invalid environment configuration: EMAIL_PROVIDER must be resend in production; RESEND_API_KEY, EMAIL_FROM, and APP_URL are required.",
    );
  }
  if (emailProvider === "resend" || data.NODE_ENV === "production") {
    const missingEmailConfig = [
      !resendApiKey ? "RESEND_API_KEY" : null,
      !emailFrom ? "EMAIL_FROM" : null,
      !rawAppUrl ? "APP_URL" : null,
    ].filter(Boolean);
    if (missingEmailConfig.length > 0) {
      throw new Error(
        `Invalid environment configuration: ${missingEmailConfig.join(
          ", ",
        )} ${
          missingEmailConfig.length === 1 ? "is" : "are"
        } required when EMAIL_PROVIDER is resend or NODE_ENV is production.`,
      );
    }
  }
  if (emailFrom && /[\r\n]/.test(emailFrom)) {
    throw new Error(
      "Invalid environment configuration: EMAIL_FROM must not contain line breaks.",
    );
  }
  let appUrl = rawAppUrl;
  if (rawAppUrl) {
    let parsedAppUrl;
    try {
      parsedAppUrl = new URL(rawAppUrl);
    } catch {
      throw new Error(
        "Invalid environment configuration: APP_URL must be a valid http(s) URL.",
      );
    }
    if (!["http:", "https:"].includes(parsedAppUrl.protocol)) {
      throw new Error(
        "Invalid environment configuration: APP_URL must be a valid http(s) URL.",
      );
    }
    appUrl = rawAppUrl.replace(/\/+$/, "");
  }

  const enabledNimcServices = [
    ...new Set(
      String(data.ENABLED_NIMC_SERVICES || "")
        .split(",")
        .map((serviceId) => serviceId.trim())
        .filter(Boolean),
    ),
  ];
  const corsOrigins = (data.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  if (
    data.NODE_ENV === "development" &&
    !corsOrigins.includes("http://127.0.0.1:3001")
  ) {
    corsOrigins.push("http://127.0.0.1:3001");
  }

  return {
    nodeEnv: data.NODE_ENV,
    host: data.HOST,
    port: data.PORT,
    uploadDir: data.UPLOAD_DIR?.trim() || undefined,
    trustProxy: parseTrustProxy(data.TRUST_PROXY, data.NODE_ENV),
    mongoUri: data.MONGODB_URI,
    mongoDbName: data.MONGODB_DB_NAME,
    jwt: {
      accessSecret: data.JWT_ACCESS_SECRET,
      refreshSecret: data.JWT_REFRESH_SECRET,
      accessTtl: data.ACCESS_TOKEN_TTL,
      refreshTtl: data.REFRESH_TOKEN_TTL,
    },
    pendingAlertHours: data.PENDING_ALERT_HOURS,
    sensitiveInputRetentionDays: data.SENSITIVE_INPUT_RETENTION_DAYS,
    uploadRetentionDays: data.UPLOAD_RETENTION_DAYS,
    pinRetentionDays: data.PIN_RETENTION_DAYS,
    pinStockLowThreshold: data.PIN_STOCK_LOW_THRESHOLD,
    identifierHashSecret: data.IDENTIFIER_HASH_SECRET,
    fieldEncryptionKey: data.FIELD_ENCRYPTION_KEY,
    monnify: {
      apiKey: data.MONNIFY_API_KEY,
      secretKey: data.MONNIFY_SECRET_KEY,
      contractCode: data.MONNIFY_CONTRACT_CODE,
      baseUrl: monnifyBaseUrl.origin,
    },
    emailProvider,
    emailFrom,
    appUrl,
    brandName: data.BRAND_NAME?.trim() || "DosaClick",
    resendApiKey,
    email: {
      provider: emailProvider,
      apiKey: resendApiKey,
      from: emailFrom,
      appUrl,
    },
    fundingFeeNaira: data.FUNDING_FEE_NAIRA,
    enabledNimcServices,
    providerMode: data.PROVIDER_MODE,
    bcryptRounds: data.BCRYPT_ROUNDS,
    rateLimit: {
      windowMs: data.RATE_LIMIT_WINDOW_MS,
      max: data.RATE_LIMIT_MAX,
      authMax: data.AUTH_RATE_LIMIT_MAX,
      sensitiveAccessMax: data.SENSITIVE_ACCESS_RATE_LIMIT_MAX,
    },
    corsOrigins,
    logLevel: data.LOG_LEVEL,
  };
};
