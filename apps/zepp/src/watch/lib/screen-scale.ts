/** Layouts are designed on a 480 × 480 round face (see docs/design/watch-redesign.html). */
export const DESIGN_SIZE = 480;

export type ScreenScale = {
  width: number;
  height: number;
  /** Design length → device pixels. */
  s(value: number): number;
  /** Design x → device x. */
  x(value: number): number;
  /** Design y → device y, centred vertically on screens taller than they are wide. */
  y(value: number): number;
};

export function makeScreenScale(width: number, height: number): ScreenScale {
  const scale = width / DESIGN_SIZE;
  const offsetY = Math.max(0, Math.round((height - DESIGN_SIZE * scale) / 2));
  const s = (value: number): number => Math.round(value * scale);
  return { width, height, s, x: s, y: (value) => s(value) + offsetY };
}
