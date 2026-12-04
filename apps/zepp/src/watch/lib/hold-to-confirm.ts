export const HOLD_TO_LOCK_MS = 1500;

export type HoldState =
  | { kind: "idle" }
  | { kind: "holding"; since: number }
  | { kind: "confirmed" };

export type HoldEvent =
  | { type: "press"; at: number }
  | { type: "release" }
  | { type: "tick"; at: number };

/** Hold-to-confirm: confirms once the press lasts `durationMs`; releasing early cancels. */
export function stepHold(
  state: HoldState,
  event: HoldEvent,
  durationMs = HOLD_TO_LOCK_MS
): HoldState {
  switch (event.type) {
    case "press":
      return state.kind === "idle" ? { kind: "holding", since: event.at } : state;
    case "release":
      return state.kind === "holding" ? { kind: "idle" } : state;
    case "tick":
      if (state.kind === "holding" && event.at - state.since >= durationMs)
        return { kind: "confirmed" };
      return state;
  }
}

export function holdProgress(state: HoldState, now: number, durationMs = HOLD_TO_LOCK_MS): number {
  if (state.kind === "confirmed") return 1;
  if (state.kind === "idle") return 0;
  return Math.min(1, Math.max(0, (now - state.since) / durationMs));
}
