import type { T3GetReplyResult } from "@zpr/contract/operations/t3-get-reply";

export const REPLY_POLL_INTERVAL_MS = 4000;
/** T3 may still report the previous status for a moment after accepting a prompt. */
export const REPLY_START_GRACE_MS = 20000;
export const REPLY_WATCH_LIMIT_MS = 10 * 60000;
export const REPLY_MAX_CONSECUTIVE_ERRORS = 4;

const WORKING_STATUSES = [
  "running",
  "starting",
  "queued",
  "pending",
  "busy",
  "working",
  "thinking",
  "streaming",
  "in_progress",
];

export function isWorkingStatus(status: string): boolean {
  return WORKING_STATUSES.indexOf(status.toLowerCase()) >= 0;
}

/** Follows one delivered prompt until its thread stops working. */
export type ReplyWatch = {
  startedAt: number;
  /** Latest reply text seen before the prompt was delivered, if known. */
  baseline: string | null;
  sawWorking: boolean;
  errors: number;
};

export type ReplyWatchStep =
  | { kind: "continue"; watch: ReplyWatch }
  | { kind: "ready"; reply: string | null; state: string }
  | { kind: "timeout" }
  | { kind: "failed" };

export function startReplyWatch(now: number, baseline: string | null): ReplyWatch {
  return { startedAt: now, baseline, sawWorking: false, errors: 0 };
}

export function stepReplyWatch(
  watch: ReplyWatch,
  outcome: { ok: true; result: T3GetReplyResult } | { ok: false },
  now: number
): ReplyWatchStep {
  const elapsed = now - watch.startedAt;
  if (!outcome.ok) {
    const errors = watch.errors + 1;
    if (errors >= REPLY_MAX_CONSECUTIVE_ERRORS) return { kind: "failed" };
    if (elapsed >= REPLY_WATCH_LIMIT_MS) return { kind: "timeout" };
    return { kind: "continue", watch: { ...watch, errors } };
  }

  const { state, reply } = outcome.result;
  const text = reply ? reply.text : null;
  if (isWorkingStatus(state)) {
    if (elapsed >= REPLY_WATCH_LIMIT_MS) return { kind: "timeout" };
    return { kind: "continue", watch: { ...watch, sawWorking: true, errors: 0 } };
  }

  const isNewReply = text !== null && text !== watch.baseline;
  if (watch.sawWorking || isNewReply || elapsed >= REPLY_START_GRACE_MS) {
    return { kind: "ready", reply: text, state };
  }
  return { kind: "continue", watch: { ...watch, errors: 0 } };
}
