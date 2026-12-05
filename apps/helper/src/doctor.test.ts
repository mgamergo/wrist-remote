import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { formatDoctorReport, runDoctor } from "./doctor";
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
  return fs.mkdtempSync(path.join(os.tmpdir(), "zpr-doctor-test-"));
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

describe("doctor", () => {
  test("runs read-only checks and prints the tailscale hint", async () => {
    const dir = tempDir();
    const { configPath } = writeConfigAndToken(dir);
    const calls: string[][] = [];
    const result = await runDoctor({
      argv: ["--config", configPath],
      env: {},
      runner: doctorRunner(calls),
      platform: "linux",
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
      platform: "linux",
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
      platform: "linux",
      uid: 1000,
    });

    expect(result.ok).toBe(false);
    expect(result.checks[0]?.name).toBe("config");
    expect(result.checks[0]?.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
  test("reports T3 as disabled when t3Project is unset", async () => {
    const dir = tempDir();
    const { configPath } = writeConfigAndToken(dir, { t3Project: undefined });
    const calls: string[][] = [];
    const result = await runDoctor({
      argv: ["--config", configPath],
      env: {},
      runner: doctorRunner(calls),
      platform: "linux",
      uid: 1000,
    });

    expect(result.ok).toBe(true);
    expect(result.checks.find((check) => check.name === "t3")?.detail).toContain("disabled");
    expect(calls.some((argv) => argv[1] === "--version")).toBe(false);
  });

  test("fails clearly on an unsupported host OS", async () => {
    const dir = tempDir();
    const { configPath } = writeConfigAndToken(dir);
    const result = await runDoctor({
      argv: ["--config", configPath],
      env: {},
      runner: doctorRunner(),
      platform: "darwin",
      uid: 1000,
    });

    const platformCheck = result.checks.find((check) => check.name === "platform");
    expect(result.ok).toBe(false);
    expect(platformCheck?.detail).toContain("Linux only");
  });
});
