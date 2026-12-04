import { generateRequestId } from "@zpr/client-core/request-id";
import type { RequestId } from "@zpr/contract/envelope";
import type { WatchRpcResult } from "./watch-rpc";

export type SendLifecycle = "idle" | "sending" | "delivered" | "retryable" | "delivery_unknown";

export type ThreadDraftState = {
  threadId: string;
  draftText: string | null;
  requestId: RequestId | null;
  lifecycle: SendLifecycle;
  draftVersion: number;
  lastError: string | null;
};

export function initialThreadState(threadId: string): ThreadDraftState {
  return {
    threadId,
    draftText: null,
    requestId: null,
    lifecycle: "idle",
    draftVersion: 0,
    lastError: null,
  };
}

export function composeDraft(
  state: ThreadDraftState,
  text: string,
  requestId: RequestId = generateRequestId()
): ThreadDraftState {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > 2000) {
    throw new TypeError("draft must be 1..2000 non-space characters");
  }
  return {
    ...state,
    draftText: trimmed,
    requestId,
    lifecycle: "idle",
    draftVersion: state.draftVersion + 1,
    lastError: null,
  };
}

export function clearDraft(state: ThreadDraftState): ThreadDraftState {
  return { ...state, draftText: null, requestId: null, lifecycle: "idle", lastError: null };
}

export function beginSend(state: ThreadDraftState): {
  state: ThreadDraftState;
  request: { id: RequestId; text: string } | null;
} {
  if (state.draftText === null || state.requestId === null || state.lifecycle === "sending") {
    return { state, request: null };
  }
  return {
    state: { ...state, lifecycle: "sending" },
    request: { id: state.requestId, text: state.draftText },
  };
}

export function completeSend(
  state: ThreadDraftState,
  id: RequestId,
  result: WatchRpcResult<"t3.sendPrompt">
): ThreadDraftState {
  if (state.requestId !== id) return state;

  if (result.ok && result.result.delivered === true) {
    return { ...state, draftText: null, requestId: null, lifecycle: "delivered", lastError: null };
  }
  if (!result.ok && result.error.code === "delivery_unknown") {
    return {
      ...state,
      draftText: null,
      requestId: null,
      lifecycle: "delivery_unknown",
      lastError: null,
    };
  }
  return {
    ...state,
    lifecycle: "retryable",
    lastError: result.ok ? "Not delivered" : result.error.message,
  };
}

export function canSend(state: ThreadDraftState): boolean {
  return state.draftText !== null && state.requestId !== null && state.lifecycle !== "sending";
}

export function draftStatusText(state: ThreadDraftState): string {
  switch (state.lifecycle) {
    case "idle":
      return state.draftText === null ? "" : `Send:\n${state.draftText}`;
    case "sending":
      return "Sending…";
    case "delivered":
      return "Delivered ✓";
    case "retryable":
      return `${state.lastError ?? "Not delivered"} — tap Send to retry`;
    case "delivery_unknown":
      return "Delivery unknown — tap ↻ Reply to check";
  }
}

export function nextCannedPrompt(
  prompts: readonly string[],
  currentIndex: number
): { index: number; text: string | null } {
  if (prompts.length === 0) return { index: -1, text: null };
  const next = currentIndex + 1;
  if (next >= prompts.length) return { index: -1, text: null };
  return { index: next, text: prompts[next] ?? null };
}
