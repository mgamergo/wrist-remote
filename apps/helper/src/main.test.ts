import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateToken } from "./config";
import { main } from "./main";

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "zpr-main-test-"));
}

describe("help", () => {
  test("--help and -h print usage to stdout and exit 0", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const originalLog = console.log;
    const originalError = console.error;
    console.log = (value?: unknown) => {
      stdout.push(String(value));
    };
    console.error = (value?: unknown) => {
      stderr.push(String(value));
    };
    try {
      expect(await main(["--help"], {})).toBe(0);
      expect(await main(["-h"], {})).toBe(0);
    } finally {
      console.log = originalLog;
      console.error = originalError;
    }

    expect(stdout).toHaveLength(2);
    expect(stdout[0]).toContain("usage:");
    expect(stdout[0]).toContain("zpr-helper serve");
    expect(stderr).toHaveLength(0);
  });
});

describe("token generate", () => {
  test("creates a 0600 token file containing a long token", () => {
    const dir = tempDir();
    const tokenPath = path.join(dir, "nested", "token");
    const printedToken = generateToken(tokenPath);

    expect(printedToken.length).toBeGreaterThanOrEqual(32);
    expect(fs.readFileSync(tokenPath, "utf8").trim()).toBe(printedToken);
    expect(fs.statSync(tokenPath).mode & 0o777).toBe(0o600);
  });
});
