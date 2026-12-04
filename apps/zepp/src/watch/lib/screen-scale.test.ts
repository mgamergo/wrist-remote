import { describe, expect, test } from "bun:test";
import { makeScreenScale } from "./screen-scale";

describe("makeScreenScale", () => {
  test("is the identity on a 480 px round face", () => {
    const screen = makeScreenScale(480, 480);
    expect(screen.s(132)).toBe(132);
    expect(screen.y(240)).toBe(240);
  });

  test("scales the Active 2 round face", () => {
    const screen = makeScreenScale(466, 466);
    expect(screen.s(480)).toBe(466);
    expect(screen.x(240)).toBe(233);
  });

  test("centres the design vertically on a taller square screen", () => {
    const screen = makeScreenScale(390, 450);
    expect(screen.s(480)).toBe(390);
    expect(screen.y(0)).toBe(30);
    expect(screen.y(480)).toBe(420);
  });
});
