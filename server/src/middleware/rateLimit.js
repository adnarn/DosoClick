import rateLimit from "express-rate-limit";

const limiterHandler = (req, res) => {
  res.status(429).json({
    success: false,
    error: {
      code: "RATE_LIMITED",
      message: "Too many requests. Please try again later.",
    },
  });
};

export const createApiLimiter = (config) =>
  rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: limiterHandler,
  });

export const createAuthLimiter = (config) =>
  rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.authMax,
    standardHeaders: true,
    legacyHeaders: false,
    handler: limiterHandler,
  });

export const createSensitiveAccessLimiter = (config, { scope = "sensitive" } = {}) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Math.max(
      1,
      Number(config?.rateLimit?.sensitiveAccessMax) || 20,
    ),
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) =>
      `sensitive-access:${scope}:${req.user?.id || "anonymous"}`,
    handler: limiterHandler,
  });
