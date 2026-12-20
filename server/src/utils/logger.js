import { redactForLog, redactString } from "./redact.js";

const LEVELS = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

/**
 * Minimal JSON line logger that always redacts sensitive data before writing.
 */
export const createLogger = ({
  level = "info",
  sink,
  base = {},
} = {}) => {
  const threshold = LEVELS[level] ?? LEVELS.info;
  const write = (line) => {
    if (typeof sink === "function") sink(line);
    else process.stdout.write(line);
  };

  const log = (lvl, message, meta) => {
    if (LEVELS[lvl] < threshold) return;
    const record = {
      time: new Date().toISOString(),
      level: lvl,
      message: redactString(String(message ?? "")),
    };

    const mergedMeta = { ...base, ...(meta || {}) };
    if (Object.keys(mergedMeta).length > 0) {
      record.meta = redactForLog(mergedMeta);
    }

    write(`${JSON.stringify(record)}\n`);
  };

  return {
    debug: (message, meta) => log("debug", message, meta),
    info: (message, meta) => log("info", message, meta),
    warn: (message, meta) => log("warn", message, meta),
    error: (message, meta) => log("error", message, meta),
  };
};
