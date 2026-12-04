import type { ThreadDraftState } from "./thread-state";
import { formatElapsed } from "./thread-visual";

export type OrbMode = "idle" | "sending" | "delivered" | "thinking" | "ready" | "error";

/** Where the reply watch for the last delivered prompt is. */
export type WatchPhase = "none" | "delivered" | "thinking" | "timeout" | "failed";

export type LeftAction = "mic" | "redo";
export type RightAction = "leave" | "send" | "check";

export type ThreadScreen = {
  orbMode: OrbMode;
  /** The orb shrinks to the top while a draft takes the centre. */
  compact: boolean;
  label: string;
  sub: string;
  draftText: string | null;
  left: LeftAction | null;
  right: RightAction;
};

/** How long the "Delivered" confirmation stays before the orb starts thinking. */
export const DELIVERED_FLASH_MS = 1200;

export function threadScreen(
  draft: ThreadDraftState,
  watch: WatchPhase,
  thinkingMs: number
): ThreadScreen {
  const base = { compact: false, draftText: null, left: "mic", right: "leave" } as const;
  switch (draft.lifecycle) {
    case "sending":
      return {
        ...base,
        orbMode: "sending",
        label: "Sending",
        sub: "via phone · tailnet",
        left: null,
      };
    case "retryable":
      return {
        ...base,
        orbMode: "error",
        label: "Not delivered",
        sub: draft.lastError ?? "Tap send to retry",
        left: "redo",
        right: "send",
      };
    case "delivery_unknown":
      return {
        ...base,
        orbMode: "error",
        label: "Not sure it arrived",
        sub: "check the reply before resending",
        right: "check",
      };
    case "delivered":
      return deliveredScreen(watch, thinkingMs);
    case "idle":
      if (draft.draftText !== null) {
        return {
          orbMode: "idle",
          compact: true,
          label: "",
          sub: "tap text to edit",
          draftText: draft.draftText,
          left: "redo",
          right: "send",
        };
      }
      return { ...base, orbMode: "idle", label: "Tap to talk", sub: "" };
  }
}

function deliveredScreen(watch: WatchPhase, thinkingMs: number): ThreadScreen {
  const base = { compact: false, draftText: null, left: "mic", right: "leave" } as const;
  switch (watch) {
    case "none":
    case "delivered":
      return { ...base, orbMode: "delivered", label: "Delivered", sub: "T3 accepted it" };
    case "thinking":
      return {
        ...base,
        orbMode: "thinking",
        label: "Thinking",
        sub: `delivered · ${formatElapsed(thinkingMs)}`,
      };
    case "timeout":
      return { ...base, orbMode: "idle", label: "Still working", sub: "⋯ → Read reply later" };
    case "failed":
      return { ...base, orbMode: "error", label: "Lost contact", sub: "⋯ → Read reply to check" };
  }
}
