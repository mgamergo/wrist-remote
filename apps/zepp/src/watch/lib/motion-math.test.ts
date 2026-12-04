import { describe, expect, test } from "bun:test";
import { arcAngles, clamp, ease, lerp, spinAngles, sweepAngles, wrapDegrees } from "./motion-math";

describe("ease", () => {
  test("every curve starts at 0, ends at 1 and clamps outside [0, 1]", () => {
    for (const rate of ["linear", "easein", "easeout", "easeinout"] as const) {
      expect(ease(rate, 0)).toBe(0);
      expect(ease(rate, 1)).toBe(1);
      expect(ease(rate, -2)).toBe(0);
      expect(ease(rate, 3)).toBe(1);
    }
  });

  test("easeout is ahead of linear and easein behind it mid-way", () => {
    expect(ease("easeout", 0.5)).toBeGreaterThan(0.5);
    expect(ease("easein", 0.5)).toBeLessThan(0.5);
    expect(ease("easeinout", 0.5)).toBeCloseTo(0.5);
  });
});

describe("angles", () => {
  test("wrapDegrees keeps angles in [0, 360)", () => {
    expect(wrapDegrees(370)).toBe(10);
    expect(wrapDegrees(-90)).toBe(270);
    expect(wrapDegrees(360)).toBe(0);
  });

  test("sweepAngles starts at 12 o'clock and wraps past 3 o'clock", () => {
    expect(sweepAngles(0)).toEqual({ start: 270, end: 270 });
    expect(sweepAngles(0.5)).toEqual({ start: 270, end: 90 });
    expect(sweepAngles(2).end).toBeCloseTo(269.5);
  });

  test("arcAngles never produces a zero-length full circle", () => {
    const full = arcAngles(0, 720);
    expect(full.end).toBeCloseTo(359.5);
  });

  test("spinAngles advances with time in either direction", () => {
    expect(spinAngles(500, 360, 90)).toEqual({ start: 180, end: 270 });
    expect(spinAngles(250, -360, 90, 0)).toEqual({ start: 270, end: 0 });
  });

  test("clamp and lerp", () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(lerp(10, 20, 0.25)).toBe(12.5);
  });
});
