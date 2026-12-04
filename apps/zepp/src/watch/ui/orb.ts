import type { OrbSize } from "../lib/asset-catalog";
import {
  CHECK_SIZE,
  checkAsset,
  GLOW_FACTOR,
  glowAsset,
  ORB_SIZES,
  orbAsset,
} from "../lib/asset-catalog";
import { spinAngles } from "../lib/motion-math";
import { PALETTE } from "../lib/palette";
import type { OrbMode } from "../lib/thread-screen";
import type { AnimHandle } from "./motion";
import { animate, breathe, fadeIn, ticker } from "./motion";
import { screen } from "./screen";
import type { ArcHandle, WidgetHandle } from "./widgets";
import { arc, image, setVisible } from "./widgets";

type Spinner = { arc: ArcHandle; degPerSecond: number; span: number; phase: number };

const TRACK_COLOR = 0x1f1f22;
const RING_SOFT = 0x99401f; // accent at ~60% over black
const RING_FAINT = 0x4d3629; // accent highlight at ~30% over black

export type Orb = {
  setMode(mode: OrbMode): void;
  setVisible(visible: boolean): void;
  stop(): void;
};

/**
 * The animated orb. Glow breathing, fades and the error shake run as native firmware
 * animations; only the ring spinners use the JS ticker, and only in sending/thinking.
 */
export function createOrb(cx: number, cy: number, size: OrbSize, withRings: boolean): Orb {
  const diameter = ORB_SIZES[size];
  const radius = diameter / 2;
  const glow = image(glowAsset(size), cx, cy, diameter * GLOW_FACTOR);
  const glowError = withRings
    ? image(glowAsset(size, "error"), cx, cy, diameter * GLOW_FACTOR)
    : null;

  const track = withRings ? arc(cx, cy, radius + 16, 3, TRACK_COLOR, 0, 359.5) : null;
  const rings = withRings
    ? {
        a: arc(cx, cy, radius + 16, 3, PALETTE.accentHi, 0, 90),
        b: arc(cx, cy, radius + 32, 3, RING_SOFT, 0, 90),
        c: arc(cx, cy, radius + 48, 3, RING_FAINT, 0, 90),
      }
    : null;

  const core = image(orbAsset(size), cx, cy, diameter);
  const coreError = withRings ? image(orbAsset(size, "error"), cx, cy, diameter) : null;
  const check = withRings ? image(checkAsset(), cx, cy, CHECK_SIZE) : null;
  const coreErrorX = screen.x(cx) - Math.round(screen.s(diameter) / 2);

  const optional = [glowError, coreError, check].filter((w): w is WidgetHandle => w !== null);
  let anims: AnimHandle[] = [];
  let stopSpin: (() => void) | null = null;
  let visible = true;
  let mode: OrbMode = "idle";

  function stopMotion(): void {
    for (const anim of anims) anim.stop();
    anims = [];
    if (stopSpin) stopSpin();
    stopSpin = null;
  }

  function showRings(spinners: Spinner[]): void {
    const all = rings ? [rings.a, rings.b, rings.c] : [];
    for (const ring of all)
      setVisible(
        ring.widget,
        spinners.some((s) => s.arc === ring)
      );
    if (spinners.length === 0) return;
    const started = Date.now();
    stopSpin = ticker.add((now) => {
      for (const s of spinners) {
        const angles = spinAngles(now - started, s.degPerSecond, s.span, s.phase);
        s.arc.setAngles(angles.start, angles.end);
      }
      return true;
    });
  }

  function apply(): void {
    stopMotion();
    const error = mode === "error" && coreError !== null && glowError !== null;
    setVisible(glow, visible && !error);
    setVisible(core, visible && !error);
    if (glowError) setVisible(glowError, visible && error);
    if (coreError) setVisible(coreError, visible && error);
    if (check) setVisible(check, visible && mode === "delivered");
    if (track) setVisible(track.widget, visible && mode === "sending");
    if (!visible) {
      showRings([]);
      return;
    }

    switch (mode) {
      case "idle":
        anims.push(breathe(glow, 3600));
        showRings([]);
        break;
      case "sending":
        anims.push(breathe(glow, 1000, 150));
        showRings(rings ? [{ arc: rings.a, degPerSecond: 400, span: 90, phase: 270 }] : []);
        break;
      case "delivered":
        anims.push(
          animate(glow, [{ prop: "alpha", from: 255, to: 150, duration: 600, rate: "easeout" }])
        );
        if (check) anims.push(fadeIn(check, 260));
        showRings([]);
        break;
      case "thinking":
        anims.push(breathe(glow, 1600, 130));
        showRings(
          rings
            ? [
                { arc: rings.a, degPerSecond: 327, span: 180, phase: 270 },
                { arc: rings.b, degPerSecond: -190, span: 90, phase: 90 },
                { arc: rings.c, degPerSecond: 129, span: 90, phase: 180 },
              ]
            : []
        );
        break;
      case "ready":
        anims.push(breathe(glow, 2000, 170));
        showRings([]);
        break;
      case "error":
        if (coreError) {
          anims.push(
            animate(coreError, [
              { prop: "x", from: coreErrorX, to: coreErrorX - screen.s(6), duration: 60 },
              {
                prop: "x",
                from: coreErrorX - screen.s(6),
                to: coreErrorX + screen.s(6),
                duration: 80,
                offset: 60,
              },
              {
                prop: "x",
                from: coreErrorX + screen.s(6),
                to: coreErrorX - screen.s(4),
                duration: 80,
                offset: 140,
              },
              {
                prop: "x",
                from: coreErrorX - screen.s(4),
                to: coreErrorX,
                duration: 80,
                offset: 220,
              },
            ])
          );
        }
        showRings([]);
        break;
    }
  }

  for (const widget of optional) setVisible(widget, false);
  if (rings) for (const ring of [rings.a, rings.b, rings.c]) setVisible(ring.widget, false);
  if (track) setVisible(track.widget, false);
  apply();

  return {
    setMode(next: OrbMode): void {
      if (next === mode) return;
      mode = next;
      apply();
    },
    setVisible(next: boolean): void {
      if (next === visible) return;
      visible = next;
      apply();
    },
    stop: stopMotion,
  };
}
