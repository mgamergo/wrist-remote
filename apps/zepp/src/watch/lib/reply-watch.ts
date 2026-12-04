import type { T3GetReplyResult } from "@zpr/contract/operations/t3-get-reply";

export const REPLY_POLL_INTERVAL_MS = 4000;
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
  /** Latest reply text before the prompt was delivered; undefined when it was never fetched. */
  baseline: string | null | undefined;
  sawWorking: boolean;
  errors: number;
};

export type ReplyWatchStep =
  | { kind: "continue"; watch: ReplyWatch }
  | { kind: "ready"; reply: string | null; state: string }
  | { kind: "timeout" }
  | { kind: "failed" };

export function startReplyWatch(now: number, baseline: string | null | undefined): ReplyWatch {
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

  // T3 can report the previous idle state and answer for a while after accepting a prompt,
  // so only a reply that differs from the baseline counts. Without a baseline, any reply
  // after a working status counts.
  const isNewReply =
    text !== null && (watch.baseline === undefined ? watch.sawWorking : text !== watch.baseline);
  if (isNewReply) return { kind: "ready", reply: text, state };
  if (elapsed >= REPLY_WATCH_LIMIT_MS) return { kind: "timeout" };
  return { kind: "continue", watch: { ...watch, errors: 0 } };
}
