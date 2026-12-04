import type { RgbaImage } from "./png";

export type Rgb = readonly [number, number, number];
export type Point = readonly [number, number];

/** Signed distance shapes in image pixel space; negative inside. */
export type Shape = (x: number, y: number) => number;

export function hex(value: number): Rgb {
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

export function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Analytic anti-aliasing: pixel coverage of a shape from its distance at the pixel centre. */
export function coverage(distance: number): number {
  return clamp01(0.5 - distance);
}

export function disc(center: Point, radius: number): Shape {
  return (x, y) => Math.hypot(x - center[0], y - center[1]) - radius;
}

export function ring(center: Point, radius: number, halfWidth: number): Shape {
  return (x, y) => Math.abs(Math.hypot(x - center[0], y - center[1]) - radius) - halfWidth;
}

export function segment(a: Point, b: Point, halfWidth: number): Shape {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSq = dx * dx + dy * dy;
  return (x, y) => {
    const t = lengthSq === 0 ? 0 : clamp01(((x - a[0]) * dx + (y - a[1]) * dy) / lengthSq);
    return Math.hypot(x - (a[0] + dx * t), y - (a[1] + dy * t)) - halfWidth;
  };
}

export function polyline(points: readonly Point[], halfWidth: number): Shape {
  const parts: Shape[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (a && b) parts.push(segment(a, b, halfWidth));
  }
  return union(...parts);
}

/**
 * Stroked circular arc. Angles are in degrees in screen space (y grows downwards, so a
 * positive sweep turns clockwise on screen).
 */
export function arc(
  center: Point,
  radius: number,
  startDeg: number,
  sweepDeg: number,
  halfWidth: number
): Shape {
  const toRad = Math.PI / 180;
  const start = startDeg * toRad;
  const sweep = sweepDeg * toRad;
  const end = start + sweep;
  const endpoint = (angle: number): Point => [
    center[0] + radius * Math.cos(angle),
    center[1] + radius * Math.sin(angle),
  ];
  const [sx, sy] = endpoint(start);
  const [ex, ey] = endpoint(end);
  const full = Math.PI * 2;
  return (x, y) => {
    const angle = Math.atan2(y - center[1], x - center[0]);
    let offset = sweep >= 0 ? angle - start : start - angle;
    offset = ((offset % full) + full) % full;
    if (offset <= Math.abs(sweep)) {
      return Math.abs(Math.hypot(x - center[0], y - center[1]) - radius) - halfWidth;
    }
    return Math.min(Math.hypot(x - sx, y - sy), Math.hypot(x - ex, y - ey)) - halfWidth;
  };
}

/** Outline of a rounded rectangle given by its centre and half extents. */
export function roundedRectOutline(
  center: Point,
  halfSize: Point,
  cornerRadius: number,
  halfWidth: number
): Shape {
  return (x, y) => {
    const qx = Math.abs(x - center[0]) - halfSize[0] + cornerRadius;
    const qy = Math.abs(y - center[1]) - halfSize[1] + cornerRadius;
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    const inside = Math.min(Math.max(qx, qy), 0);
    return Math.abs(outside + inside - cornerRadius) - halfWidth;
  };
}

export function union(...shapes: Shape[]): Shape {
  return (x, y) => {
    let distance = Number.POSITIVE_INFINITY;
    for (const shape of shapes) distance = Math.min(distance, shape(x, y));
    return distance;
  };
}

/** Maps a shape defined in a `box`-unit viewbox onto an image area. */
export function fitViewBox(shape: Shape, box: number, origin: Point, size: number): Shape {
  const scale = size / box;
  return (x, y) => shape((x - origin[0]) / scale, (y - origin[1]) / scale) * scale;
}

/** Source-over composite of a flat colour with the given per-pixel coverage. */
export function paint(
  image: RgbaImage,
  color: Rgb,
  alphaAt: (x: number, y: number) => number
): void {
  for (let py = 0; py < image.height; py += 1) {
    for (let px = 0; px < image.width; px += 1) {
      const alpha = clamp01(alphaAt(px + 0.5, py + 0.5));
      if (alpha <= 0) continue;
      blendPixel(image, px, py, color, alpha);
    }
  }
}

export function paintShape(image: RgbaImage, color: Rgb, shape: Shape, opacity = 1): void {
  paint(image, color, (x, y) => coverage(shape(x, y)) * opacity);
}

export function blendPixel(
  image: RgbaImage,
  px: number,
  py: number,
  color: Rgb,
  alpha: number
): void {
  const i = (py * image.width + px) * 4;
  const dstA = (image.data[i + 3] ?? 0) / 255;
  const outA = alpha + dstA * (1 - alpha);
  if (outA <= 0) return;
  for (let c = 0; c < 3; c += 1) {
    const dst = image.data[i + c] ?? 0;
    const value = ((color[c] ?? 0) * alpha + dst * dstA * (1 - alpha)) / outA;
    image.data[i + c] = Math.round(value);
  }
  image.data[i + 3] = Math.round(outA * 255);
}
