import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  type HelperConfig,
  isLoopbackHost,
  loadConfig,
  loadToken,
  parseServeArgs,
  tokenFileMode,
} from "./config";

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "zpr-config-test-"));
}

function writeConfig(directory: string, value: Record<string, unknown>): string {
  const configPath = path.join(directory, "config.json");
  fs.writeFileSync(configPath, JSON.stringify(value));
  return configPath;
}

function baseConfig(overrides: Partial<HelperConfig> = {}): HelperConfig {
  return {
    listenHost: "127.0.0.1",
    port: 8787,
    tokenFile: "/tmp/token",
    stateFile: "/tmp/state.sqlite",
    t3Bin: "t3",
    t3Project: "project",
    maxBodyBytes: 8192,
    configPath: "/tmp/config.json",
    ...overrides,
  };
}

describe("parseServeArgs", () => {
  test("parses config and rejects removed non-loopback flag", () => {
    expect(parseServeArgs(["--config", "~/config.json"])).toEqual({
      configPath: "~/config.json",
    });
    expect(() => parseServeArgs(["--allow-non-loopback"])).toThrow("unknown argument");
    expect(() => parseServeArgs(["--config"])).toThrow("--config requires a path");
    expect(() => parseServeArgs(["--bogus"])).toThrow("unknown argument");
  });
});

describe("loadConfig", () => {
  test("uses XDG defaults and validates a strict config object", () => {
    const dir = tempDir();
    const xdgConfig = path.join(dir, "xdg-config");
    const xdgState = path.join(dir, "xdg-state");
    const configDir = path.join(xdgConfig, "zepp-pc-remote");
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, "config.json"), JSON.stringify({ t3Project: "project" }));

    const config = loadConfig({
      env: { XDG_CONFIG_HOME: xdgConfig, XDG_STATE_HOME: xdgState },
      homedir: path.join(dir, "home"),
    });

    expect(config.configPath).toBe(path.join(configDir, "config.json"));
    expect(config.tokenFile).toBe(path.join(configDir, "token"));
    expect(config.stateFile).toBe(path.join(xdgState, "zepp-pc-remote", "idempotency.sqlite"));
    expect(config.listenHost).toBe("127.0.0.1");
    expect(config.port).toBe(8787);
  });

  test("rejects unknown keys, invalid values, and non-loopback listeners", () => {
    const dir = tempDir();
    for (const value of [
      { t3Project: "project", extra: true },
      { t3Project: "project", port: 0 },
      { t3Project: "project", lockSessionId: "-bad" },
      { t3Project: "project", t3ThreadAllowlist: ["ok", ""] },
      { t3Project: "" },
      { t3ThreadAllowlist: ["thread-1"] },
    ]) {
      const configPath = writeConfig(dir, value);
      expect(() => loadConfig({ argv: ["--config", configPath], env: {} })).toThrow(
        "invalid config"
      );
    }

    const remotePath = writeConfig(dir, { t3Project: "project", listenHost: "0.0.0.0" });
    expect(() => loadConfig({ argv: ["--config", remotePath], env: {} })).toThrow(
      "listenHost must be loopback"
    );
  });

  test("treats t3Project as optional so the T3 integration can be turned off", () => {
    const configPath = writeConfig(tempDir(), {});
    const config = loadConfig({ argv: ["--config", configPath], env: {} });
    expect(config.t3Project).toBeUndefined();
    expect("t3Project" in config).toBe(false);
  });

  test("expands home paths and accepts optional overrides", () => {
    const dir = tempDir();
    const home = path.join(dir, "home");
    const configPath = writeConfig(dir, {
      t3Project: "project",
      tokenFile: "~/token",
      stateFile: "~/state.sqlite",
      lockSessionId: "session-1",
      t3ThreadAllowlist: ["thread-1"],
      maxBodyBytes: 1024,
    });

    const config = loadConfig({ argv: ["--config", configPath], env: {}, homedir: home });
    expect(config.tokenFile).toBe(path.join(home, "token"));
    expect(config.stateFile).toBe(path.join(home, "state.sqlite"));
    expect(config.lockSessionId).toBe("session-1");
    expect(config.t3ThreadAllowlist).toEqual(["thread-1"]);
    expect(config.maxBodyBytes).toBe(1024);
  });
});

describe("tokens", () => {
  test("ZPR_TOKEN overrides the token file and must be at least 32 characters", () => {
    const config = baseConfig();
    expect(loadToken(config, { ZPR_TOKEN: "x".repeat(32) })).toBe("x".repeat(32));
    expect(() => loadToken(config, { ZPR_TOKEN: "short" })).toThrow("at least 32");
  });

  test("rejects a token file with permissions other than 0600", () => {
    const dir = tempDir();
    const tokenPath = path.join(dir, "token");
    fs.writeFileSync(tokenPath, `${"x".repeat(32)}\n`, { mode: 0o644 });
    fs.chmodSync(tokenPath, 0o644);
    expect(() => loadToken(baseConfig({ tokenFile: tokenPath }), {})).toThrow("mode 0600");
  });

  test("token file mode reports permission bits", () => {
    const dir = tempDir();
    const tokenPath = path.join(dir, "token");
    fs.writeFileSync(tokenPath, `${"x".repeat(32)}\n`, { mode: 0o600 });
    fs.chmodSync(tokenPath, 0o600);
    expect(tokenFileMode(tokenPath)).toBe(0o600);
    expect(loadToken(baseConfig({ tokenFile: tokenPath }), {})).toBe("x".repeat(32));
  });
});

describe("isLoopbackHost", () => {
  test("accepts IPv4/IPv6 loopback and localhost only", () => {
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("127.5.6.7")).toBe(true);
    expect(isLoopbackHost("::1")).toBe(true);
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("0.0.0.0")).toBe(false);
    expect(isLoopbackHost("192.168.1.2")).toBe(false);
  });
});
