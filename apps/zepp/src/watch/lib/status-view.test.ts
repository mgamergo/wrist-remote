import { describe, expect, test } from "bun:test";
import { formatStatus } from "./status-view";

describe("formatStatus", () => {
  test("formats the compact status body", () => {
    expect(
      formatStatus({
        hostname: "workstation",
        uptimeSec: 90061,
        loadAvg: [0.25, 0.5, 1],
        memory: { totalMB: 1000, availableMB: 250 },
        battery: { percent: 80, charging: true },
        time: "now",
      })
    ).toBe("workstation\nUp 1d 1h · Load 0.3\nMem 75% used\nBat 80% ⚡");
  });

  test("handles missing battery and zero memory without NaN", () => {
    const text = formatStatus({
      hostname: "host",
      uptimeSec: 30,
      loadAvg: [0, 0, 0],
      memory: { totalMB: 0, availableMB: 0 },
      battery: null,
      time: "now",
    });
    expect(text).toContain("Mem 0% used");
    expect(text).not.toContain("Bat");
  });
});
