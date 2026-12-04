import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { systemStatusResultSchema } from "@zpr/contract";
import { getSystemStatus } from "./status";

describe("getSystemStatus", () => {
  test("returns the contract shape and uses MemAvailable", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zpr-status-test-"));
    const meminfo = path.join(dir, "meminfo");
    fs.writeFileSync(meminfo, "MemTotal:       2048000 kB\nMemAvailable:   1024000 kB\n");

    const status = await getSystemStatus({
      powerSupplyPath: path.join(dir, "missing"),
      meminfoPath: meminfo,
    });
    expect(systemStatusResultSchema.safeParse(status).success).toBe(true);
    expect(status.memory.availableMB).toBe(1000);
    expect(status.battery).toBeNull();
  });
});
