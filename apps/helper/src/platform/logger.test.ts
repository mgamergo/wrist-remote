import { describe, expect, test } from "bun:test";
import { createJsonLogger, redactSensitive } from "./logger";

describe("redacting JSON logger", () => {
  test("redacts tokens, prompts, replies, authorization, passwords, and secrets recursively", () => {
    const redacted = redactSensitive({
      id: "id",
      token: "secret-token",
      nested: { prompt: "say this", reply: { text: "answer" }, safe: "kept" },
      authorization: "Bearer x",
      password: "pw",
      clientSecret: "secret",
    }) as Record<string, unknown>;

    expect(redacted.id).toBe("id");
    expect(redacted.token).toBe("[redacted]");
    const nested = redacted.nested as Record<string, unknown>;
    expect(nested.prompt).toBe("[redacted]");
    expect(nested.safe).toBe("kept");
    expect(nested.reply).toBe("[redacted]");
    expect(redacted.authorization).toBe("[redacted]");
    expect(redacted.password).toBe("[redacted]");
    expect(redacted.clientSecret).toBe("[redacted]");
  });

  test("writes one JSON line", () => {
    const lines: string[] = [];
    const logger = createJsonLogger((line) => lines.push(line));
    logger.log({ time: "time", outcome: "ok", token: "hidden" });
    expect(lines).toHaveLength(1);
    const line = lines[0];
    if (!line) throw new Error("missing log line");
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed).toEqual({ time: "time", outcome: "ok", token: "[redacted]" });
  });
});
