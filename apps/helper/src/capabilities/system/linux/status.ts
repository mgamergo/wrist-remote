import fs from "node:fs/promises";
import os from "node:os";
import type { SystemStatusResult } from "@zpr/contract";
import { readBattery } from "./battery";

function megabytes(bytes: number): number {
  return Math.floor(bytes / (1024 * 1024));
}

async function readAvailableMB(meminfoPath: string): Promise<number> {
  try {
    const text = await fs.readFile(meminfoPath, "utf8");
    const match = text.match(/^MemAvailable:\s+(\d+)\s+kB/m);
    if (match) return Math.floor(Number(match[1]) / 1024);
  } catch {}
  return megabytes(os.freemem());
}

export async function getSystemStatus({
  powerSupplyPath = "/sys/class/power_supply",
  meminfoPath = "/proc/meminfo",
}: {
  powerSupplyPath?: string;
  meminfoPath?: string;
} = {}): Promise<SystemStatusResult> {
  const [availableMB, battery] = await Promise.all([
    readAvailableMB(meminfoPath),
    readBattery(powerSupplyPath),
  ]);
  return {
    hostname: os.hostname(),
    uptimeSec: Math.floor(os.uptime()),
    loadAvg: os.loadavg() as [number, number, number],
    memory: { totalMB: megabytes(os.totalmem()), availableMB },
    battery,
    time: new Date().toISOString(),
  };
}
