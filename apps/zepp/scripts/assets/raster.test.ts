import { describe, expect, test } from "bun:test";
import { createImage } from "./png";
import { arc, coverage, disc, paintShape, roundedRectOutline, segment } from "./raster";

describe("raster shapes", () => {
  test("coverage is full inside, empty outside and half on the edge", () => {
    expect(coverage(-3)).toBe(1);
    expect(coverage(3)).toBe(0);
    expect(coverage(0)).toBe(0.5);
  });

  test("disc and segment distances", () => {
    expect(disc([0, 0], 5)(3, 4)).toBeCloseTo(0);
    expect(segment([0, 0], [10, 0], 1)(5, 3)).toBeCloseTo(2);
    expect(segment([0, 0], [10, 0], 1)(13, 4)).toBeCloseTo(4);
  });

  test("arc only covers its sweep (screen space, clockwise positive)", () => {
    const bottomHalf = arc([0, 0], 10, 0, 180, 1);
    expect(bottomHalf(0, 10)).toBeCloseTo(-1); // 6 o'clock is inside the sweep
    expect(bottomHalf(0, -10)).toBeGreaterThan(5); // 12 o'clock is not
  });

  test("rounded rect outline is zero on its edge", () => {
    const outline = roundedRectOutline([0, 0], [5, 3], 1, 0);
    expect(outline(5, 0)).toBeCloseTo(0);
    expect(outline(0, 0)).toBeCloseTo(3);
  });

  test("paintShape writes opaque pixels inside and leaves outside transparent", () => {
    const image = createImage(10, 10);
    paintShape(image, [255, 0, 0], disc([5, 5], 3));
    expect(image.data[(5 * 10 + 5) * 4 + 3]).toBe(255);
    expect(image.data[(0 * 10 + 0) * 4 + 3]).toBe(0);
  });
});
