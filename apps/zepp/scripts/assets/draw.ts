import type { ButtonTone, DotTone, IconName, OrbTone } from "../../src/watch/lib/asset-catalog";
import { PALETTE } from "../../src/watch/lib/palette";
import { ICON_VIEWBOX, iconShape } from "./icons";
import type { RgbaImage } from "./png";
import { createImage } from "./png";
import type { Rgb } from "./raster";
import {
  clamp01,
  coverage,
  disc,
  fitViewBox,
  hex,
  mixRgb,
  paint,
  paintShape,
  ring,
  smoothstep,
} from "./raster";

const ORB_COLORS: Record<OrbTone, { hi: Rgb; base: Rgb; lo: Rgb }> = {
  ember: { hi: hex(PALETTE.accentHi), base: hex(PALETTE.accent), lo: hex(PALETTE.accentLo) },
  error: { hi: hex(PALETTE.redHi), base: hex(PALETTE.red), lo: hex(PALETTE.redLo) },
};

/** Sphere with a radial gradient lit from the upper left, plus a soft specular highlight. */
export function drawOrb(diameter: number, tone: OrbTone): RgbaImage {
  const image = createImage(diameter, diameter);
  const colors = ORB_COLORS[tone];
  const radius = diameter / 2;
  const lightX = diameter * 0.34;
  const lightY = diameter * 0.3;
  const reach = diameter * 0.962; // distance from the light point to the farthest corner
  for (let py = 0; py < diameter; py += 1) {
    for (let px = 0; px < diameter; px += 1) {
      const x = px + 0.5;
      const y = py + 0.5;
      const alpha = coverage(Math.hypot(x - radius, y - radius) - radius);
      if (alpha <= 0) continue;
      const t = clamp01(Math.hypot(x - lightX, y - lightY) / reach);
      const color =
        t < 0.42
          ? mixRgb(colors.hi, colors.base, t / 0.42)
          : mixRgb(colors.base, colors.lo, (t - 0.42) / 0.58);
      const i = (py * diameter + px) * 4;
      image.data[i] = Math.round(color[0]);
      image.data[i + 1] = Math.round(color[1]);
      image.data[i + 2] = Math.round(color[2]);
      image.data[i + 3] = Math.round(alpha * 255);
    }
  }
  // Specular highlight: a blurred, tilted ellipse in the upper left.
  const cx = diameter * 0.37;
  const cy = diameter * 0.28;
  const rx = diameter * 0.13;
  const ry = diameter * 0.08;
  const tilt = (-30 * Math.PI) / 180;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  paint(image, [255, 255, 255], (x, y) => {
    const dx = x - cx;
    const dy = y - cy;
    const u = (dx * cos + dy * sin) / rx;
    const v = (-dx * sin + dy * cos) / ry;
    const inside = coverage(Math.hypot(x - radius, y - radius) - radius);
    return 0.5 * (1 - smoothstep(0.35, 1.25, Math.hypot(u, v))) * inside;
  });
  return image;
}

/** Halo drawn behind the orb; its alpha is what the breathing animation modulates. */
export function drawGlow(orbDiameter: number, canvas: number, tone: OrbTone): RgbaImage {
  const image = createImage(canvas, canvas);
  const center = canvas / 2;
  const orbRadius = orbDiameter / 2;
  const edge = canvas / 2;
  const color = ORB_COLORS[tone].base;
  paint(image, color, (x, y) => {
    const r = Math.hypot(x - center, y - center);
    const falloff = 1 - smoothstep(orbRadius * 0.7, edge, r);
    return 0.78 * falloff ** 1.6;
  });
  return image;
}

const BUTTON_COLORS: Record<
  ButtonTone,
  { normal: number; pressed: number; icon: number; outline?: number }
> = {
  dark: { normal: PALETTE.card2, pressed: PALETTE.card2Pressed, icon: PALETTE.text },
  red: { normal: PALETTE.red, pressed: PALETTE.redPressed, icon: PALETTE.text },
  accent: { normal: PALETTE.accent, pressed: PALETTE.accentPressed, icon: PALETTE.black },
  lock: {
    normal: PALETTE.lockBg,
    pressed: PALETTE.lockBgPressed,
    icon: PALETTE.text,
    outline: PALETTE.red,
  },
};

export function drawButton(
  diameter: number,
  icon: IconName,
  tone: ButtonTone,
  pressed: boolean
): RgbaImage {
  const image = createImage(diameter, diameter);
  const colors = BUTTON_COLORS[tone];
  const radius = diameter / 2;
  paintShape(image, hex(pressed ? colors.pressed : colors.normal), disc([radius, radius], radius));
  if (colors.outline !== undefined) {
    const width = Math.max(1.5, diameter / 75);
    paintShape(image, hex(colors.outline), ring([radius, radius], radius - width, width / 2));
  }
  const iconSize = diameter * 0.44;
  const origin = radius - iconSize / 2;
  paintShape(
    image,
    hex(colors.icon),
    fitViewBox(iconShape(icon), ICON_VIEWBOX, [origin, origin], iconSize)
  );
  return image;
}

const DOT_COLORS: Record<DotTone, number> = {
  live: PALETTE.accent,
  idle: PALETTE.dim,
  error: PALETTE.red,
  waiting: PALETTE.accentHi,
};

export function drawDot(diameter: number, tone: DotTone): RgbaImage {
  const image = createImage(diameter, diameter);
  const radius = diameter / 2;
  paintShape(image, hex(DOT_COLORS[tone]), disc([radius, radius], radius * 0.82));
  return image;
}

export function drawCheck(size: number): RgbaImage {
  const image = createImage(size, size);
  paintShape(image, [255, 255, 255], fitViewBox(iconShape("check"), ICON_VIEWBOX, [0, 0], size));
  return image;
}
