const REDACTED_KEYS = new Set([
  "password",
  "token",
  "accessToken",
  "refreshToken",
  "idToken",
  "authorization",
  "apiKey",
  "aiServiceApiKey",
  "secret",
  "mockAuthSecret",
  "internalApiKey",
]);

function redact(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (REDACTED_KEYS.has(key) || key.toLowerCase().includes("secret") || key.toLowerCase().includes("apikey")) {
      result[key] = "[REDACTED]";
    } else {
      result[key] = redact(val, depth + 1);
    }
  }
  return result;
}

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;

type LogLevel = keyof typeof LEVELS;

function emit(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
  const configured = (process.env.LOG_LEVEL as LogLevel) || "info";
  if (LEVELS[level] < (LEVELS[configured] ?? 20)) return;
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: "drishtiai-backend",
    message,
    ...(meta ? { meta: redact(meta) } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  debug: (message: string, meta?: Record<string, unknown>) => emit("debug", message, meta),
  info: (message: string, meta?: Record<string, unknown>) => emit("info", message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => emit("warn", message, meta),
  error: (message: string, meta?: Record<string, unknown>) => emit("error", message, meta),
};
