import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "./config";
import { createHelperHandlers, formatDoctorReport, generateToken, main, runDoctor } from "./main";
import type { CommandResult } from "./platform/process";

function commandResult(overrides: Partial<CommandResult> = {}): CommandResult {
  return {
    spawned: true,
    exitCode: 0,
    signal: null,
    killed: false,
    timedOut: false,
    stdout: "",
    stderr: "",
    spawnError: null,
    stdinError: null,
    ...overrides,
  };
}

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "zpr-main-test-"));
}

function writeConfigAndToken(
  dir: string,
  config: Record<string, unknown> = {}
): { configPath: string; tokenPath: string } {
  const tokenPath = path.join(dir, "token");
  fs.writeFileSync(tokenPath, `${"x".repeat(32)}\n`, { mode: 0o600 });
  fs.chmodSync(tokenPath, 0o600);
  const configPath = path.join(dir, "config.json");
  fs.writeFileSync(
    configPath,
    JSON.stringify({ t3Project: "/project", tokenFile: tokenPath, ...config })
  );
  return { configPath, tokenPath };
}

function doctorRunner(calls: string[][] = []) {
  return async (argv: readonly string[]) => {
    calls.push([...argv]);
    if (argv[1] === "--version") return commandResult({ stdout: "t3 v0.1.13\n" });
    if (argv[1] === "list-sessions") return commandResult({ stdout: "1 1000 user seat0\n" });
    if (argv[1] === "show-session") {
      return commandResult({
        stdout: "User=1000\nType=wayland\nClass=user\nSeat=seat0\nRemote=no\n",
      });
    }
    return commandResult({ exitCode: 1 });
  };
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

describe("doctor", () => {
  test("runs read-only checks and prints the tailscale hint", async () => {
    const dir = tempDir();
    const { configPath } = writeConfigAndToken(dir);
    const calls: string[][] = [];
    const result = await runDoctor({
      argv: ["--config", configPath],
      env: {},
      runner: doctorRunner(calls),
      uid: 1000,
    });

    expect(result.ok).toBe(true);
    expect(result.checks.map((check) => check.name)).toEqual([
      "config",
      "token",
      "t3",
      "graphical session",
    ]);
    expect(result.tailscaleHint).toContain("tailscale serve");
    expect(calls.some((argv) => argv.includes("lock-session"))).toBe(false);
    expect(calls.some((argv) => argv.includes("send"))).toBe(false);

    const report = formatDoctorReport(result);
    expect(report).toContain("ok config:");
    expect(report).toContain("ok token:");
    expect(report).toContain("ok t3: t3 v0.1.13");
    expect(report).toContain("tailscale serve hint:");
  });

  test("validates a configured lock session override instead of trusting it", async () => {
    const dir = tempDir();
    const { configPath } = writeConfigAndToken(dir, { lockSessionId: "session_9" });
    const calls: string[][] = [];
    const runner = async (argv: readonly string[]) => {
      calls.push([...argv]);
      if (argv[1] === "--version") return commandResult({ stdout: "t3 v0.1.13\n" });
      if (argv[1] === "show-session") {
        return commandResult({
          stdout: "User=1001\nType=wayland\nClass=user\nSeat=seat0\nRemote=no\n",
        });
      }
      return commandResult({ exitCode: 1 });
    };

    const result = await runDoctor({
      argv: ["--config", configPath],
      env: {},
      runner,
      uid: 1000,
    });

    const sessionCheck = result.checks.find((check) => check.name === "graphical session");
    expect(result.ok).toBe(false);
    expect(sessionCheck?.ok).toBe(false);
    expect(sessionCheck?.detail).toContain("configured override session_9");
    expect(calls.some((argv) => argv[1] === "list-sessions")).toBe(false);
    expect(calls.some((argv) => argv[1] === "lock-session")).toBe(false);
  });

  test("reports failures without changing anything", async () => {
    const dir = tempDir();
    const configPath = path.join(dir, "missing.json");
    const calls: string[][] = [];
    const result = await runDoctor({
      argv: ["--config", configPath],
      env: {},
      runner: doctorRunner(calls),
      uid: 1000,
    });

    expect(result.ok).toBe(false);
    expect(result.checks[0]?.name).toBe("config");
    expect(result.checks[0]?.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe("createHelperHandlers", () => {
  test("assembles all five compile-time operation handlers", () => {
    const dir = tempDir();
    const { configPath, tokenPath } = writeConfigAndToken(dir);
    const config = loadConfig({ argv: ["--config", configPath], env: {} });
    expect(config.tokenFile).toBe(tokenPath);
    const handlers = createHelperHandlers(config, doctorRunner());
    expect(Object.keys(handlers).sort()).toEqual([
      "system.lockScreen",
      "system.status",
      "t3.getReply",
      "t3.listThreads",
      "t3.sendPrompt",
    ]);
  });
});
