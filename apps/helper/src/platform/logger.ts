export type LogWriter = (line: string) => void;

const SENSITIVE_KEY_PARTS = ["token", "authorization", "prompt", "password", "secret"];
const SENSITIVE_EXACT_KEYS = new Set(["text", "reply"]);

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  return (
    SENSITIVE_EXACT_KEYS.has(lower) || SENSITIVE_KEY_PARTS.some((part) => lower.includes(part))
  );
}

export function redactSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => redactSensitive(item));
  if (value !== null && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      output[key] = isSensitiveKey(key) ? "[redacted]" : redactSensitive(item);
    }
    return output;
  }
  return value;
}

export type JsonLogger = {
  log(entry: Record<string, unknown>): void;
};

export function createJsonLogger(
  write: LogWriter = (line) => process.stderr.write(`${line}\n`)
): JsonLogger {
  return {
    log(entry) {
      try {
        write(JSON.stringify(redactSensitive(entry)));
      } catch {
        write(JSON.stringify({ time: new Date().toISOString(), outcome: "internal" }));
      }
    },
  };
}
