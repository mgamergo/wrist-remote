import { describe, expect, test } from "bun:test";
import {
  formatClock,
  formatElapsed,
  relativeTime,
  threadStatusLabel,
  threadSubtitle,
  threadTone,
  typeRanges,
} from "./thread-visual";

const NOW = Date.parse("2026-12-04T12:00:00.000Z");

describe("threadTone", () => {
  test("maps T3 statuses to dot tones", () => {
    expect(threadTone("running")).toBe("live");
    expect(threadTone("waiting")).toBe("waiting");
    expect(threadTone("Error")).toBe("error");
    expect(threadTone("completed")).toBe("idle");
    expect(threadTone("idle")).toBe("idle");
  });

  test("labels running threads as thinking", () => {
    expect(threadStatusLabel("running")).toBe("thinking");
    expect(threadStatusLabel("Completed")).toBe("completed");
  });
});

describe("relativeTime", () => {
  test("formats compact ages", () => {
    expect(relativeTime("2026-12-04T11:59:40.000Z", NOW)).toBe("now");
    expect(relativeTime("2026-12-04T11:56:00.000Z", NOW)).toBe("4m");
    expect(relativeTime("2026-12-04T08:00:00.000Z", NOW)).toBe("4h");
    expect(relativeTime("2026-12-02T11:00:00.000Z", NOW)).toBe("2d");
  });

  test("handles missing, invalid and future timestamps", () => {
    expect(relativeTime(null, NOW)).toBe("");
    expect(relativeTime("not a date", NOW)).toBe("");
    expect(relativeTime("2026-12-05T00:00:00.000Z", NOW)).toBe("now");
  });

  test("threadSubtitle joins status and age", () => {
    expect(threadSubtitle("running", "2026-12-04T11:59:59.000Z", NOW)).toBe("thinking · now");
    expect(threadSubtitle("idle", null, NOW)).toBe("idle");
  });
});

describe("formatters", () => {
  test("formatElapsed", () => {
    expect(formatElapsed(12_400)).toBe("12s");
    expect(formatElapsed(75_000)).toBe("1m 15s");
    expect(formatElapsed(-5)).toBe("0s");
  });

  test("formatClock in 12 and 24 hour modes", () => {
    expect(formatClock(8, 0, false)).toBe("8:00");
    expect(formatClock(20, 5, true)).toBe("8:05");
    expect(formatClock(0, 30, true)).toBe("12:30");
    expect(formatClock(0, 30, false)).toBe("0:30");
  });
});

describe("typeRanges", () => {
  test("groups contiguous rows of the same type", () => {
    expect(typeRanges([2, 1, 1, 2])).toEqual([
      { start: 0, end: 0, type_id: 2 },
      { start: 1, end: 2, type_id: 1 },
      { start: 3, end: 3, type_id: 2 },
    ]);
    expect(typeRanges([])).toEqual([]);
  });
});
