import { describe, expect, test } from "bun:test";
import { threadScreen } from "./thread-screen";
import type { ThreadDraftState } from "./thread-state";
import { initialThreadState } from "./thread-state";

function state(overrides: Partial<ThreadDraftState>): ThreadDraftState {
  return { ...initialThreadState("thread-1"), ...overrides };
}

describe("threadScreen", () => {
  test("empty thread invites talking with mic and leave", () => {
    const screen = threadScreen(state({}), "none", 0);
    expect(screen).toMatchObject({
      orbMode: "idle",
      label: "Tap to talk",
      left: "mic",
      right: "leave",
    });
    expect(screen.compact).toBe(false);
  });

  test("a draft shrinks the orb and offers re-record and send", () => {
    const screen = threadScreen(state({ draftText: "run the tests", requestId: "abc" }), "none", 0);
    expect(screen).toMatchObject({
      compact: true,
      draftText: "run the tests",
      left: "redo",
      right: "send",
    });
  });

  test("sending hides the left action so a second prompt cannot start mid-send", () => {
    const screen = threadScreen(
      state({ lifecycle: "sending", draftText: "x", requestId: "a" }),
      "none",
      0
    );
    expect(screen).toMatchObject({ orbMode: "sending", left: null, right: "leave" });
  });

  test("delivered flashes, then thinks with an elapsed counter", () => {
    const delivered = state({ lifecycle: "delivered" });
    expect(threadScreen(delivered, "delivered", 0).orbMode).toBe("delivered");
    const thinking = threadScreen(delivered, "thinking", 12_300);
    expect(thinking).toMatchObject({
      orbMode: "thinking",
      label: "Thinking",
      sub: "delivered · 12s",
    });
  });

  test("delivery_unknown never offers a blind resend", () => {
    const screen = threadScreen(state({ lifecycle: "delivery_unknown" }), "none", 0);
    expect(screen.orbMode).toBe("error");
    expect(screen.right).toBe("check");
    expect(screen.left).toBe("mic");
  });

  test("retryable keeps the draft id path: redo or send again", () => {
    const screen = threadScreen(
      state({ lifecycle: "retryable", draftText: "x", requestId: "a", lastError: "Phone offline" }),
      "none",
      0
    );
    expect(screen).toMatchObject({
      orbMode: "error",
      sub: "Phone offline",
      left: "redo",
      right: "send",
    });
  });

  test("watch timeout and failure are explained", () => {
    const delivered = state({ lifecycle: "delivered" });
    expect(threadScreen(delivered, "timeout", 0).label).toBe("Still working");
    expect(threadScreen(delivered, "failed", 0).orbMode).toBe("error");
  });
});
