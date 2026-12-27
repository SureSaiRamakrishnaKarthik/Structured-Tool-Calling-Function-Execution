export type LogLevel = "info" | "warn" | "error";

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  event: string;
  requestId?: string;
  data?: Record<string, unknown>;
}

const REDACTED_KEYS = new Set([
  "api_key",
  "apikey",
  "llm_api_key",
  "authorization",
  "token",
  "secret",
  "password",
]);

function sanitize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitize);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      if (REDACTED_KEYS.has(key.toLowerCase())) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = sanitize(val);
      }
    }
    return out;
  }
  return value;
}

function writeLog(
  level: LogLevel,
  event: string,
  requestId?: string,
  data?: Record<string, unknown>
): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ...(requestId ? { requestId } : {}),
    ...(data ? { data: sanitize(data) as Record<string, unknown> } : {}),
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
  info: (event: string, requestId?: string, data?: Record<string, unknown>) =>
    writeLog("info", event, requestId, data),
  warn: (event: string, requestId?: string, data?: Record<string, unknown>) =>
    writeLog("warn", event, requestId, data),
  error: (event: string, requestId?: string, data?: Record<string, unknown>) =>
    writeLog("error", event, requestId, data),
};
