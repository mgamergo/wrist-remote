export type Easing = "linear" | "easein" | "easeout" | "easeinout";

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Cubic easing curves, matching the names Zepp's native widget animation accepts. */
export function ease(rate: Easing, t: number): number {
  const x = clamp(t, 0, 1);
  switch (rate) {
    case "linear":
      return x;
    case "easein":
      return x * x * x;
    case "easeout":
      return 1 - (1 - x) * (1 - x) * (1 - x);
    case "easeinout":
      return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) * (-2 * x + 2) * (-2 * x + 2)) / 2;
  }
}

export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/** Normalises an angle in degrees into [0, 360). */
export function wrapDegrees(angle: number): number {
  const wrapped = angle % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

/**
 * Start and end angles for an ARC widget. Zepp measures from 3 o'clock; ends are wrapped
 * into [0, 360) and a start larger than the end means the arc crosses 3 o'clock.
 */
export type ArcAngles = { start: number; end: number };

export function arcAngles(startDeg: number, spanDeg: number): ArcAngles {
  const span = clamp(spanDeg, 0, 359.5);
  return { start: wrapDegrees(startDeg), end: wrapDegrees(startDeg + span) };
}

/** An arc that starts at 12 o'clock and fills clockwise by `fraction`. */
export function sweepAngles(fraction: number): ArcAngles {
  return arcAngles(270, 360 * clamp(fraction, 0, 1));
}

/** A segment of `spanDeg` spinning at `degPerSecond` (negative spins the other way). */
export function spinAngles(
  elapsedMs: number,
  degPerSecond: number,
  spanDeg: number,
  phaseDeg = 0
): ArcAngles {
  return arcAngles(phaseDeg + (degPerSecond * elapsedMs) / 1000, spanDeg);
}
