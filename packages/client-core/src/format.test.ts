import { describe, expect, test } from "bun:test";
import { formatUptime, truncate } from "./format";

describe("truncate", () => {
  test("leaves short text unchanged", () => {
    expect(truncate("hello", 5)).toBe("hello");
    expect(truncate("hello", 10)).toBe("hello");
  });

  test("truncates with a single ellipsis character", () => {
    expect(truncate("abcdef", 4)).toBe("abc…");
    expect(truncate("abcdef", 2)).toBe("a…");
  });

  test("does not split a surrogate pair at the truncation boundary", () => {
    expect(truncate("a😀b", 3)).toBe("a…");
    expect(truncate("😀ab", 2)).toBe("…");
    expect(truncate("😀a", 1)).toBe("…");
  });

  test("handles tiny limits", () => {
    expect(truncate("abcdef", 1)).toBe("a");
    expect(truncate("abcdef", 0)).toBe("");
  });
});

describe("formatUptime", () => {
  test("formats compact minute, hour, and day values", () => {
    expect(formatUptime(0)).toBe("0m");
    expect(formatUptime(59)).toBe("0m");
    expect(formatUptime(60)).toBe("1m");
    expect(formatUptime(3599)).toBe("59m");
    expect(formatUptime(3600)).toBe("1h 0m");
    expect(formatUptime(90061)).toBe("1d 1h");
  });

  test("treats negative and non-finite input as zero", () => {
    expect(formatUptime(-10)).toBe("0m");
    expect(formatUptime(Number.NaN)).toBe("0m");
    expect(formatUptime(Number.POSITIVE_INFINITY)).toBe("0m");
  });
});
