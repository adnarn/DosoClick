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
