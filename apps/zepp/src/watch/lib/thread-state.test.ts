import { describe, expect, test } from "bun:test";
import {
  acceptsThreadResult,
  beginSend,
  bindThreadResults,
  canSend,
  completeSend,
  composeDraft,
  draftStatusText,
  initialThreadState,
  nextCannedPrompt,
} from "./thread-state";
import type { WatchRpcResult } from "./watch-rpc";

function sendSuccess(id: string): WatchRpcResult<"t3.sendPrompt"> {
  return {
    ok: true,
    id,
    op: "t3.sendPrompt",
    result: { threadId: "t1", delivered: true, messageId: "m1" },
  };
}

describe("thread draft state machine", () => {
  test("keeps one request id across retries of one composed message", () => {
    let state = composeDraft(initialThreadState("t1"), "hello", "stable-id");
    const first = beginSend(state);
    state = first.state;
    state = completeSend(state, "stable-id", {
      ok: false,
      id: "stable-id",
      op: "t3.sendPrompt",
      error: { code: "network", message: "No connection" },
    });
    const second = beginSend(state);

    expect(first.request?.id).toBe("stable-id");
    expect(second.request?.id).toBe("stable-id");
    expect(second.request?.text).toBe("hello");
    expect(canSend(state)).toBe(true);
    expect(draftStatusText(state)).toBe("No connection — tap Send to retry");
  });

  test("clears the draft only on a true delivered receipt", () => {
    let state = composeDraft(initialThreadState("t1"), "hello", "stable-id");
    state = beginSend(state).state;
    state = completeSend(state, "stable-id", sendSuccess("stable-id"));

    expect(state.draftText).toBeNull();
    expect(state.lifecycle).toBe("delivered");
    expect(draftStatusText(state)).toBe("Delivered ✓");
  });

  test("delivery_unknown clears retry and points the user at Check reply", () => {
    let state = composeDraft(initialThreadState("t1"), "hello", "stable-id");
    state = beginSend(state).state;
    state = completeSend(state, "stable-id", {
      ok: false,
      id: "stable-id",
      op: "t3.sendPrompt",
      error: { code: "delivery_unknown", message: "Delivery unknown" },
    });

    expect(state.lifecycle).toBe("delivery_unknown");
    expect(canSend(state)).toBe(false);
    expect(draftStatusText(state)).toContain("Reply to check");
  });

  test("stale completion does not clobber a newer draft", () => {
    let state = composeDraft(initialThreadState("t1"), "old", "old-id");
    state = beginSend(state).state;
    state = composeDraft(state, "new", "new-id");
    const afterStale = completeSend(state, "old-id", sendSuccess("old-id"));

    expect(afterStale.draftText).toBe("new");
    expect(afterStale.requestId).toBe("new-id");
    expect(afterStale.lifecycle).toBe("idle");
  });

  test("discards completions bound to a replaced page instance or thread", () => {
    let firstPage = composeDraft(initialThreadState("t1", 1), "hello", "stable-id");
    firstPage = beginSend(firstPage).state;
    const firstBinding = bindThreadResults(firstPage);
    const replacedPage = initialThreadState("t1", 2);
    const otherThread = initialThreadState("t2", 1);

    expect(acceptsThreadResult(firstBinding, firstPage)).toBe(true);
    expect(acceptsThreadResult(firstBinding, replacedPage)).toBe(false);
    expect(acceptsThreadResult(firstBinding, otherThread)).toBe(false);
    expect(completeSend(replacedPage, "stable-id", sendSuccess("stable-id"), firstBinding)).toBe(
      replacedPage
    );
    expect(
      completeSend(firstPage, "stable-id", sendSuccess("stable-id"), firstBinding).lifecycle
    ).toBe("delivered");
  });

  test("canned prompts cycle and then clear", () => {
    const prompts = ["one", "two"];
    const first = nextCannedPrompt(prompts, -1);
    const second = nextCannedPrompt(prompts, first.index);
    const clear = nextCannedPrompt(prompts, second.index);

    expect(first).toEqual({ index: 0, text: "one" });
    expect(second).toEqual({ index: 1, text: "two" });
    expect(clear).toEqual({ index: -1, text: null });
  });
});
