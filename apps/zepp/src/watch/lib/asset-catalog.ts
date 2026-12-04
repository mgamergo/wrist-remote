/**
 * Names and design sizes of the generated PNGs in assets/<target>/ui/. Shared by the pages
 * and scripts/generate-assets.ts so the two cannot drift apart.
 */

export const ORB_SIZES = { lg: 132, md: 84, sm: 46 } as const;
export type OrbSize = keyof typeof ORB_SIZES;
export type OrbTone = "ember" | "error";

/** Glow images are this many times the orb diameter so the halo can fade out fully. */
export const GLOW_FACTOR = 2;

export type IconName = "mic" | "x" | "send" | "redo" | "check" | "dots" | "list" | "pulse" | "lock";
export type ButtonTone = "dark" | "red" | "accent" | "lock";

export const BUTTONS = {
  mic: { icon: "mic", tone: "dark", size: 100 },
  leave: { icon: "x", tone: "red", size: 100 },
  send: { icon: "send", tone: "accent", size: 100 },
  redo: { icon: "redo", tone: "dark", size: 100 },
  check: { icon: "check", tone: "dark", size: 100 },
  menu: { icon: "dots", tone: "dark", size: 62 },
  threads: { icon: "list", tone: "dark", size: 92 },
  status: { icon: "pulse", tone: "dark", size: 92 },
  lock: { icon: "lock", tone: "dark", size: 92 },
  lockHold: { icon: "lock", tone: "lock", size: 150 },
} as const satisfies Record<string, { icon: IconName; tone: ButtonTone; size: number }>;
export type ButtonName = keyof typeof BUTTONS;

export const DOT_SIZE = 16;
export type DotTone = "live" | "idle" | "error" | "waiting";
export const DOT_TONES: readonly DotTone[] = ["live", "idle", "error", "waiting"];

export const CHECK_SIZE = 56;

export function orbAsset(size: OrbSize, tone: OrbTone = "ember"): string {
  return `ui/orb-${tone}-${size}.png`;
}

export function glowAsset(size: OrbSize, tone: OrbTone = "ember"): string {
  return `ui/glow-${tone}-${size}.png`;
}

export function buttonAsset(name: ButtonName, pressed = false): string {
  return `ui/btn-${name}${pressed ? "-pressed" : ""}.png`;
}

export function dotAsset(tone: DotTone): string {
  return `ui/dot-${tone}.png`;
}

export function checkAsset(): string {
  return "ui/check.png";
}
