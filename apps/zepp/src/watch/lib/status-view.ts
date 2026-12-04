import { formatUptime } from "@zpr/client-core/format";
import type { SystemStatusResult } from "@zpr/contract/operations/system-status";
import { clamp } from "./motion-math";

/** The load ring is full at this 1-minute load average; the helper does not report core counts. */
export const LOAD_RING_FULL_SCALE = 4;

export type StatusSummary = {
  hostname: string;
  uptime: string;
  /** Ring fill fractions in [0, 1]; battery is null when the PC has none. */
  battery: number | null;
  memory: number;
  load: number;
  batteryText: string;
  memoryText: string;
  loadText: string;
  /** One-line summary for the home screen. */
  homeLine: string;
};

export function summarizeStatus(result: SystemStatusResult): StatusSummary {
  const memoryUsed =
    result.memory.totalMB > 0
      ? clamp(1 - result.memory.availableMB / result.memory.totalMB, 0, 1)
      : 0;
  const load = result.loadAvg[0] ?? 0;
  const battery = result.battery;
  const batteryText = battery
    ? `battery ${battery.percent}%${battery.charging ? " ⚡" : ""}`
    : "battery n/a";
  const uptime = formatUptime(result.uptimeSec);
  const homeParts = ["online"];
  if (battery) homeParts.push(`${battery.percent}%`);
  homeParts.push(uptime);
  return {
    hostname: result.hostname,
    uptime: `up ${uptime}`,
    battery: battery ? clamp(battery.percent / 100, 0, 1) : null,
    memory: memoryUsed,
    load: clamp(load / LOAD_RING_FULL_SCALE, 0, 1),
    batteryText,
    memoryText: `memory ${Math.round(memoryUsed * 100)}%`,
    loadText: `load ${load.toFixed(2)}`,
    homeLine: homeParts.join(" · "),
  };
}
