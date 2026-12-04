import fs from "node:fs/promises";
import path from "node:path";

export type BatteryStatus = {
  percent: number;
  charging: boolean;
};

async function readTrimmed(pathname: string): Promise<string | null> {
  try {
    return (await fs.readFile(pathname, "utf8")).trim();
  } catch {
    return null;
  }
}

export async function readBattery(
  powerSupplyPath = "/sys/class/power_supply"
): Promise<BatteryStatus | null> {
  let entries: string[];
  try {
    entries = await fs.readdir(powerSupplyPath);
  } catch {
    return null;
  }

  for (const entry of entries) {
    const directory = path.join(powerSupplyPath, entry);
    const type = await readTrimmed(path.join(directory, "type"));
    if (type !== "Battery") continue;

    const capacityText = await readTrimmed(path.join(directory, "capacity"));
    if (capacityText === null) continue;
    const percent = Number(capacityText);
    if (!Number.isFinite(percent)) continue;

    const status = (await readTrimmed(path.join(directory, "status")))?.toLowerCase() ?? "";
    return { percent: Math.round(percent), charging: status === "charging" };
  }
  return null;
}
