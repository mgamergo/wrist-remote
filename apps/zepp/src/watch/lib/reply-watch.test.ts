import { describe, expect, test } from "bun:test";
import {
  isWorkingStatus,
  REPLY_MAX_CONSECUTIVE_ERRORS,
  REPLY_START_GRACE_MS,
  REPLY_WATCH_LIMIT_MS,
  startReplyWatch,
  stepReplyWatch,
} from "./reply-watch";

function result(state: string, text: string | null) {
  return {
    ok: true as const,
    result: { threadId: "t", state, reply: text === null ? null : { text } },
  };
}

describe("stepReplyWatch", () => {
  test("keeps watching while the thread works, then reports the reply", () => {
    let watch = startReplyWatch(0, "old answer");
    const working = stepReplyWatch(watch, result("running", "old answer"), 4000);
    expect(working.kind).toBe("continue");
    if (working.kind !== "continue") throw new Error("unreachable");
    watch = working.watch;
    expect(watch.sawWorking).toBe(true);

    expect(stepReplyWatch(watch, result("idle", "new answer"), 8000)).toEqual({
      kind: "ready",
      reply: "new answer",
      state: "idle",
    });
  });

  test("ignores a stale idle status with the old reply during the start grace period", () => {
    const watch = startReplyWatch(0, "old answer");
    expect(stepReplyWatch(watch, result("idle", "old answer"), 4000).kind).toBe("continue");
    expect(stepReplyWatch(watch, result("idle", "old answer"), REPLY_START_GRACE_MS).kind).toBe(
      "ready"
    );
  });

  test("a new reply counts even if no working status was ever seen", () => {
    const watch = startReplyWatch(0, null);
    expect(stepReplyWatch(watch, result("completed", "fast answer"), 4000)).toEqual({
      kind: "ready",
      reply: "fast answer",
      state: "completed",
    });
  });

  test("gives up after repeated errors and after the time limit", () => {
    let watch = startReplyWatch(0, null);
    for (let i = 1; i < REPLY_MAX_CONSECUTIVE_ERRORS; i += 1) {
      const step = stepReplyWatch(watch, { ok: false }, i * 4000);
      if (step.kind !== "continue") throw new Error(`stopped early at ${i}`);
      watch = step.watch;
    }
    expect(stepReplyWatch(watch, { ok: false }, 20_000).kind).toBe("failed");

    const longRunning = { ...startReplyWatch(0, null), sawWorking: true };
    expect(stepReplyWatch(longRunning, result("running", null), REPLY_WATCH_LIMIT_MS).kind).toBe(
      "timeout"
    );
  });

  test("a successful poll resets the error count", () => {
    const watch = { ...startReplyWatch(0, null), errors: 3 };
    const step = stepReplyWatch(watch, result("running", null), 4000);
    expect(step.kind === "continue" && step.watch.errors).toBe(0);
  });
});

describe("isWorkingStatus", () => {
  test("recognises working statuses case-insensitively", () => {
    expect(isWorkingStatus("Running")).toBe(true);
    expect(isWorkingStatus("queued")).toBe(true);
    expect(isWorkingStatus("idle")).toBe(false);
    expect(isWorkingStatus("waiting")).toBe(false);
  });
});
