import { describe, expect, test } from "bun:test";
import { LOAD_RING_FULL_SCALE, summarizeStatus } from "./status-view";

describe("summarizeStatus", () => {
  test("derives ring fractions, legend and home line", () => {
    const summary = summarizeStatus({
      hostname: "haven",
      uptimeSec: 126000,
      loadAvg: [0.89, 0.5, 1],
      memory: { totalMB: 1000, availableMB: 500 },
      battery: { percent: 80, charging: true },
      time: "now",
    });
    expect(summary).toMatchObject({
      hostname: "haven",
      uptime: "up 1d 11h",
      battery: 0.8,
      memory: 0.5,
      batteryText: "battery 80% ⚡",
      memoryText: "memory 50%",
      loadText: "load 0.89",
      homeLine: "online · 80% · 1d 11h",
    });
    expect(summary.load).toBeCloseTo(0.89 / LOAD_RING_FULL_SCALE);
  });

  test("handles a PC without battery, zero memory and huge load", () => {
    const summary = summarizeStatus({
      hostname: "host",
      uptimeSec: 30,
      loadAvg: [99, 0, 0],
      memory: { totalMB: 0, availableMB: 0 },
      battery: null,
      time: "now",
    });
    expect(summary.battery).toBeNull();
    expect(summary.batteryText).toBe("battery n/a");
    expect(summary.memory).toBe(0);
    expect(summary.load).toBe(1);
    expect(summary.homeLine).toBe("online · 0m");
  });
});
