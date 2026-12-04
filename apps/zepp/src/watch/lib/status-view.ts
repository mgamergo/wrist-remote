import { formatUptime, truncate } from "@zpr/client-core/format";
import type { SystemStatusResult } from "@zpr/contract/operations/system-status";

export function formatStatus(result: SystemStatusResult): string {
  const memoryPercent =
    result.memory.totalMB > 0
      ? Math.round(100 - (100 * result.memory.availableMB) / result.memory.totalMB)
      : 0;
  const load = result.loadAvg[0] ?? 0;
  const battery = result.battery
    ? `\nBat ${result.battery.percent}%${result.battery.charging ? " ⚡" : ""}`
    : "";
  return truncate(
    `${result.hostname}\nUp ${formatUptime(result.uptimeSec)} · Load ${load.toFixed(1)}\nMem ${memoryPercent}% used${battery}`,
    160
  );
}
