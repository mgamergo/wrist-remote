import { anim_status, prop } from "@zos/ui";
import type { Easing } from "../lib/motion-math";
import { ease, lerp } from "../lib/motion-math";
import { showFault } from "./fault";
import type { WidgetHandle } from "./widgets";

/**
 * Two motion paths:
 *
 * - `animate()` hands x/y/w/h/alpha tweens to Zepp's native widget animation
 *   (`prop.ANIM`, API_LEVEL 2.0). The firmware interpolates every frame at `fps`, so these
 *   run at the panel's 60 Hz without waking JavaScript per frame.
 * - `ticker` drives what the native API cannot animate (ARC angles), with one shared
 *   timer that runs only while something is registered.
 */

export type AnimProp = "x" | "y" | "w" | "h" | "alpha";

export type AnimStep = {
  prop: AnimProp;
  from: number;
  to: number;
  duration: number;
  offset?: number;
  rate?: Easing;
};

export type AnimHandle = { stop(): void };

type MotionProps = {
  ANIM?: number;
  ANIM_STATUS?: number;
  ALPHA?: number;
  X: number;
  Y: number;
  W: number;
  H: number;
};
const props = prop as unknown as MotionProps;

const NATIVE_FPS = 60;
export const TICK_MS = 16;

function propId(name: AnimProp): number | undefined {
  switch (name) {
    case "x":
      return props.X;
    case "y":
      return props.Y;
    case "w":
      return props.W;
    case "h":
      return props.H;
    case "alpha":
      return props.ALPHA;
  }
}

/**
 * Starts a native animation. `repeat` follows the firmware: -1 loops forever, 0 plays once.
 * Falls back to the JS ticker when the firmware does not expose prop.ANIM or a property id.
 */
export function animate(
  target: WidgetHandle,
  steps: AnimStep[],
  repeat = 0,
  onComplete?: () => void
): AnimHandle {
  const animProp = props.ANIM;
  const ids = steps.map((step) => propId(step.prop));
  // Handing the firmware an undefined anim_prop is not a recoverable error, so every
  // property must resolve before the native path is used.
  if (typeof animProp === "number" && ids.every((id) => typeof id === "number")) {
    try {
      const id = target.setProperty(animProp, {
        anim_steps: steps.map((step, index) => ({
          anim_prop: ids[index],
          anim_from: step.from,
          anim_to: step.to,
          anim_rate: step.rate ?? "easeinout",
          anim_duration: step.duration,
          anim_offset: step.offset ?? 0,
        })),
        anim_fps: NATIVE_FPS,
        anim_repeat: repeat,
        anim_auto_start: 1,
        anim_auto_destroy: 1,
        ...(onComplete ? { anim_complete_func: onComplete } : {}),
      });
      return {
        stop(): void {
          if (typeof props.ANIM_STATUS !== "number") return;
          try {
            target.setProperty(props.ANIM_STATUS, { anim_id: id, anim_status: anim_status.STOP });
          } catch {
            // Already finished and destroyed by the firmware.
          }
        },
      };
    } catch {
      // Fall through to the ticker.
    }
  }
  return animateWithTicker(target, steps, repeat, onComplete);
}

function applyProp(target: WidgetHandle, name: AnimProp, value: number): void {
  const id = propId(name);
  const rounded = Math.round(value);
  if (typeof id === "number") target.setProperty(id, rounded);
  else target.setProperty(prop.MORE, { [name]: rounded });
}

function animateWithTicker(
  target: WidgetHandle,
  steps: AnimStep[],
  repeat: number,
  onComplete?: () => void
): AnimHandle {
  const cycle = steps.reduce((max, step) => Math.max(max, (step.offset ?? 0) + step.duration), 0);
  const plays = repeat < 0 ? Number.POSITIVE_INFINITY : repeat + 1;
  const started = Date.now();
  const remove = ticker.add((now) => {
    const elapsed = now - started;
    const done = elapsed >= cycle * plays;
    const t = done ? cycle : elapsed % cycle;
    for (const step of steps) {
      const local = (t - (step.offset ?? 0)) / step.duration;
      if (local < 0) continue;
      applyProp(target, step.prop, lerp(step.from, step.to, ease(step.rate ?? "easeinout", local)));
    }
    if (done && onComplete) onComplete();
    return !done;
  });
  return { stop: remove };
}

/** Breathing alpha loop: dim → bright → dim over `periodMs`, forever. */
export function breathe(target: WidgetHandle, periodMs: number, low = 110, high = 255): AnimHandle {
  const half = Math.round(periodMs / 2);
  return animate(
    target,
    [
      { prop: "alpha", from: low, to: high, duration: half },
      { prop: "alpha", from: high, to: low, duration: half, offset: half },
    ],
    -1
  );
}

export function fadeIn(target: WidgetHandle, duration = 220): AnimHandle {
  return animate(target, [{ prop: "alpha", from: 0, to: 255, duration, rate: "easeout" }]);
}

type TickFn = (now: number) => boolean | undefined;

class Ticker {
  private readonly callbacks = new Set<TickFn>();
  private timer: number | null = null;

  /** Registers a per-frame callback; return false to unregister. Returns a remover. */
  add(callback: TickFn): () => void {
    this.callbacks.add(callback);
    if (this.timer === null) this.timer = setInterval(() => this.tick(), TICK_MS);
    return () => this.remove(callback);
  }

  /** Stops every animation; pages call this from onDestroy. */
  clear(): void {
    this.callbacks.clear();
    this.stopTimer();
  }

  private remove(callback: TickFn): void {
    this.callbacks.delete(callback);
    if (this.callbacks.size === 0) this.stopTimer();
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private tick(): void {
    const now = Date.now();
    this.callbacks.forEach((callback) => {
      let keep: boolean | undefined = false;
      try {
        keep = callback(now);
      } catch (error) {
        showFault("animation frame", error);
      }
      if (keep === false) this.callbacks.delete(callback);
    });
    if (this.callbacks.size === 0) this.stopTimer();
  }
}

export const ticker = new Ticker();
