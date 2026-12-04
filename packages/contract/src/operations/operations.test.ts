import { describe, expect, test } from "bun:test";
import { systemLockScreenArgsSchema, systemLockScreenResultSchema } from "./system-lock-screen";
import type { SystemStatusResult } from "./system-status";
import { systemStatusArgsSchema, systemStatusResultSchema } from "./system-status";
import { t3GetReplyArgsSchema, t3GetReplyResultSchema } from "./t3-get-reply";
import { t3ListThreadsArgsSchema, t3ListThreadsResultSchema } from "./t3-list-threads";
import type { T3SendPromptResult } from "./t3-send-prompt";
import { t3SendPromptArgsSchema, t3SendPromptResultSchema } from "./t3-send-prompt";

describe("system.status schemas", () => {
  const result: SystemStatusResult = {
    hostname: "workstation",
    uptimeSec: 1234.5,
    loadAvg: [0.1, 0.2, 0.3],
    memory: { totalMB: 32000, availableMB: 16000 },
    battery: { percent: 84, charging: true },
    time: "2026-12-04T12:00:00.000Z",
  };

  test("accepts empty args and a valid result", () => {
    expect(systemStatusArgsSchema.parse({})).toEqual({});
    expect(systemStatusResultSchema.parse(result)).toEqual(result);
    expect(systemStatusResultSchema.parse({ ...result, battery: null }).battery).toBeNull();
  });

  test("rejects unknown keys and invalid result values", () => {
    expect(systemStatusArgsSchema.safeParse({ extra: true }).success).toBe(false);
    expect(systemStatusResultSchema.safeParse({ ...result, extra: true }).success).toBe(false);
    expect(systemStatusResultSchema.safeParse({ ...result, uptimeSec: -1 }).success).toBe(false);
    expect(systemStatusResultSchema.safeParse({ ...result, loadAvg: [1, 2] }).success).toBe(false);
    expect(
      systemStatusResultSchema.safeParse({ ...result, battery: { percent: 101, charging: false } })
        .success
    ).toBe(false);
    expect(
      systemStatusResultSchema.safeParse({
        ...result,
        memory: { totalMB: 1, availableMB: 1, extra: true },
      }).success
    ).toBe(false);
  });
});

describe("system.lockScreen schemas", () => {
  test("accepts empty args and only locked:true", () => {
    expect(systemLockScreenArgsSchema.parse({})).toEqual({});
    expect(systemLockScreenResultSchema.parse({ locked: true })).toEqual({ locked: true });
  });

  test("rejects unknown keys and false or missing locked", () => {
    expect(systemLockScreenArgsSchema.safeParse({ action: "lock" }).success).toBe(false);
    expect(systemLockScreenResultSchema.safeParse({ locked: false }).success).toBe(false);
    expect(systemLockScreenResultSchema.safeParse({}).success).toBe(false);
    expect(systemLockScreenResultSchema.safeParse({ locked: true, extra: 1 }).success).toBe(false);
  });
});

describe("t3.listThreads schemas", () => {
  const thread = { id: "t1", title: "A thread", status: "idle", updatedAt: null };
  const result = { threads: [thread] };

  test("accepts empty args and a valid thread list", () => {
    expect(t3ListThreadsArgsSchema.parse({})).toEqual({});
    expect(t3ListThreadsResultSchema.parse(result)).toEqual(result);
  });

  test("enforces the 20-thread and 60-character title limits", () => {
    const threads = Array.from({ length: 21 }, (_, index) => ({ ...thread, id: `t${index}` }));
    expect(t3ListThreadsResultSchema.safeParse({ threads }).success).toBe(false);
    expect(
      t3ListThreadsResultSchema.safeParse({ threads: [{ ...thread, title: "x".repeat(61) }] })
        .success
    ).toBe(false);
  });

  test("rejects malformed threads and unknown keys", () => {
    expect(t3ListThreadsResultSchema.safeParse({ threads: [{ ...thread, id: "" }] }).success).toBe(
      false
    );
    expect(
      t3ListThreadsResultSchema.safeParse({ threads: [{ ...thread, extra: true }] }).success
    ).toBe(false);
    expect(t3ListThreadsResultSchema.safeParse({ threads: [], extra: true }).success).toBe(false);
  });
});

describe("t3.sendPrompt schemas", () => {
  const args = { threadId: "t1", text: "ship it" };
  const result: T3SendPromptResult = { threadId: "t1", delivered: true, messageId: "m1" };

  test("accepts valid args and the receipt-shaped result", () => {
    expect(t3SendPromptArgsSchema.parse(args)).toEqual(args);
    expect(t3SendPromptResultSchema.parse(result)).toEqual(result);
  });

  test("enforces text length 1..2000 and rejects unknown keys", () => {
    expect(t3SendPromptArgsSchema.safeParse({ ...args, text: "" }).success).toBe(false);
    expect(t3SendPromptArgsSchema.safeParse({ ...args, text: "x".repeat(2001) }).success).toBe(
      false
    );
    expect(t3SendPromptArgsSchema.safeParse({ ...args, extra: true }).success).toBe(false);
  });

  test("rejects non-receipts, including delivered:false", () => {
    expect(t3SendPromptResultSchema.safeParse({ ...result, delivered: false }).success).toBe(false);
    expect(t3SendPromptResultSchema.safeParse({ ...result, messageId: "" }).success).toBe(false);
    expect(t3SendPromptResultSchema.safeParse({ ...result, extra: true }).success).toBe(false);
  });
});

describe("t3.getReply schemas", () => {
  const args = { threadId: "t1" };
  const result = { threadId: "t1", state: "done", reply: { text: "answer" } };

  test("accepts valid args and reply or null-reply results", () => {
    expect(t3GetReplyArgsSchema.parse(args)).toEqual(args);
    expect(t3GetReplyResultSchema.parse(result)).toEqual(result);
    expect(t3GetReplyResultSchema.parse({ ...result, reply: null }).reply).toBeNull();
  });

  test("enforces the 1500-character reply limit", () => {
    expect(
      t3GetReplyResultSchema.safeParse({ ...result, reply: { text: "x".repeat(1501) } }).success
    ).toBe(false);
  });

  test("rejects malformed ids, states, and unknown keys", () => {
    expect(t3GetReplyArgsSchema.safeParse({ threadId: "" }).success).toBe(false);
    expect(t3GetReplyArgsSchema.safeParse({ ...args, extra: true }).success).toBe(false);
    expect(t3GetReplyResultSchema.safeParse({ ...result, state: "" }).success).toBe(false);
    expect(
      t3GetReplyResultSchema.safeParse({ ...result, reply: { text: "ok", extra: true } }).success
    ).toBe(false);
  });
});
