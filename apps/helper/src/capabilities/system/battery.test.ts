import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readBattery } from "./battery";

describe("readBattery", () => {
  test("reads battery data through symlinks", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zpr-battery-test-"));
    const target = path.join(dir, "target-battery");
    const supplies = path.join(dir, "power_supply");
    fs.mkdirSync(target, { recursive: true });
    fs.mkdirSync(supplies);
    fs.writeFileSync(path.join(target, "type"), "Battery\n");
    fs.writeFileSync(path.join(target, "capacity"), "87\n");
    fs.writeFileSync(path.join(target, "status"), "Charging\n");
    fs.symlinkSync(target, path.join(supplies, "BAT0"), "dir");

    await expect(readBattery(supplies)).resolves.toEqual({ percent: 87, charging: true });
  });

  test("returns null when no valid battery exists", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zpr-battery-test-"));
    await expect(readBattery(dir)).resolves.toBeNull();
    await expect(readBattery(path.join(dir, "missing"))).resolves.toBeNull();
  });
});
