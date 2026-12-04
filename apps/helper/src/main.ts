import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  createLockScreenCapability,
  isGraphicalUserSession,
  resolveGraphicalSession,
} from "./capabilities/system/lock-screen";
import { getSystemStatus } from "./capabilities/system/status";
import { createT3Capability } from "./capabilities/t3/t3-cli";
import {
  expandHome,
  type HelperConfig,
  loadConfig,
  loadToken,
  parseServeArgs,
  tokenFileMode,
} from "./config";
import { startHelperServer } from "./http/server";
import { createJsonLogger } from "./platform/logger";
import { type CommandResult, type CommandRunner, defaultCommandRunner } from "./platform/process";
import type { HelperHandlers } from "./rpc/dispatcher";
import { SqliteIdempotencyStore } from "./rpc/idempotency";

function usage(): string {
  return [
    "usage:",
    "  zpr-helper serve [--config <path>]",
    "  zpr-helper token generate <path>",
    "  zpr-helper doctor [--config <path>]",
  ].join("\n");
}

function commandFailed(result: CommandResult): boolean {
  return (
    result.spawnError !== null ||
    result.stdinError !== null ||
    result.timedOut ||
    result.signal !== null ||
    result.exitCode !== 0
  );
}

export function createHelperHandlers(
  config: HelperConfig,
  runner: CommandRunner = defaultCommandRunner
): HelperHandlers {
  const lockScreen = createLockScreenCapability({
    runner,
    ...(config.lockSessionId !== undefined ? { lockSessionId: config.lockSessionId } : {}),
  });
  const t3 = createT3Capability({
    runner,
    t3Bin: config.t3Bin,
    project: config.t3Project,
    ...(config.t3ThreadAllowlist !== undefined ? { allowlist: config.t3ThreadAllowlist } : {}),
  });

  return {
    "system.status": async () => getSystemStatus(),
    "system.lockScreen": async () => lockScreen.lockScreen(),
    "t3.listThreads": async () => t3.listThreads(),
    "t3.sendPrompt": (args, context) => t3.sendPrompt(args, context),
    "t3.getReply": async (args) => t3.getReply(args),
  };
}

export function generateToken(targetPath: string): string {
  if (!targetPath) throw new Error("token generate requires a path");
  const expanded = expandHome(targetPath);
  const token = crypto.randomBytes(32).toString("base64url");
  fs.mkdirSync(path.dirname(expanded), { recursive: true });
  fs.writeFileSync(expanded, `${token}\n`, { mode: 0o600 });
  fs.chmodSync(expanded, 0o600);
  return token;
}

export type DoctorCheck = {
  name: string;
  ok: boolean;
  detail: string;
};

export type DoctorResult = {
  ok: boolean;
  checks: DoctorCheck[];
  tailscaleHint: string;
};

export async function runDoctor({
  argv = [],
  env = process.env,
  runner = defaultCommandRunner,
  uid = typeof process.getuid === "function" ? process.getuid() : -1,
}: {
  argv?: readonly string[];
  env?: Record<string, string | undefined>;
  runner?: CommandRunner;
  uid?: number;
} = {}): Promise<DoctorResult> {
  const checks: DoctorCheck[] = [];
  let config: HelperConfig | null = null;

  try {
    config = loadConfig({ argv, env });
    checks.push({ name: "config", ok: true, detail: `valid (${config.configPath})` });
  } catch (error) {
    checks.push({
      name: "config",
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  if (config) {
    if (env.ZPR_TOKEN !== undefined) {
      const ok = env.ZPR_TOKEN.trim().length >= 32;
      checks.push({
        name: "token",
        ok,
        detail: ok ? "ZPR_TOKEN is set and long enough" : "ZPR_TOKEN is shorter than 32 characters",
      });
    } else {
      try {
        const token = fs.readFileSync(config.tokenFile, "utf8").trim();
        const mode = tokenFileMode(config.tokenFile);
        const ok = token.length >= 32 && mode === 0o600;
        checks.push({
          name: "token",
          ok,
          detail: ok
            ? `readable with mode 0600 (${config.tokenFile})`
            : `must be readable, at least 32 characters, and mode 0600 (current mode ${mode === null ? "unreadable" : mode.toString(8)})`,
        });
      } catch (error) {
        checks.push({
          name: "token",
          ok: false,
          detail: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const version = await runner([config.t3Bin, "--version"], { timeoutMs: 5000 });
    if (commandFailed(version)) {
      checks.push({ name: "t3", ok: false, detail: "t3 --version failed" });
    } else {
      checks.push({
        name: "t3",
        ok: true,
        detail: version.stdout.trim().split("\n")[0] || "t3 --version succeeded",
      });
    }

    try {
      if (config.lockSessionId !== undefined) {
        const valid = await isGraphicalUserSession(runner, config.lockSessionId, uid);
        checks.push({
          name: "graphical session",
          ok: valid,
          detail: valid
            ? `configured override ${config.lockSessionId}`
            : `configured override ${config.lockSessionId} is not a graphical session for the helper user`,
        });
      } else {
        const session = await resolveGraphicalSession(runner, uid);
        checks.push({ name: "graphical session", ok: true, detail: `resolved ${session}` });
      }
    } catch (error) {
      checks.push({
        name: "graphical session",
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const port = config?.port ?? 8787;
  const tailscaleHint = `tailscale serve hint: tailscale serve --bg --https=443 http://127.0.0.1:${port}`;
  return { ok: checks.every((check) => check.ok), checks, tailscaleHint };
}

export function formatDoctorReport(result: DoctorResult): string {
  const lines = result.checks.map(
    (check) => `${check.ok ? "ok" : "fail"} ${check.name}: ${check.detail}`
  );
  lines.push(result.tailscaleHint);
  return lines.join("\n");
}

async function serve(
  argv: readonly string[],
  env: Record<string, string | undefined>
): Promise<void> {
  parseServeArgs(argv);
  const config = loadConfig({ argv, env });
  const token = loadToken(config, env);
  const store = new SqliteIdempotencyStore(config.stateFile);
  const logger = createJsonLogger();
  const server = startHelperServer({
    hostname: config.listenHost,
    port: config.port,
    token,
    maxBodyBytes: config.maxBodyBytes,
    handlers: createHelperHandlers(config),
    idempotencyStore: store,
    logger,
  });

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.error(`zpr-helper: received ${signal}, shutting down`);
    void server.stop().then(() => {
      store.close();
      process.exit(0);
    });
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
  console.log(`zpr-helper listening on ${config.listenHost}:${server.port}`);
}

export async function main(
  argv: readonly string[] = process.argv.slice(2),
  env: Record<string, string | undefined> = process.env
): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (command === "--help" || command === "-h") {
      console.log(usage());
      return 0;
    }
    if (command === "serve") {
      await serve(rest, env);
      return 0;
    }
    if (command === "token" && rest[0] === "generate" && rest.length === 2) {
      const target = rest[1];
      if (!target) throw new Error("token generate requires a path");
      console.log(generateToken(target));
      return 0;
    }
    if (command === "doctor") {
      const result = await runDoctor({ argv: rest, env });
      console.log(formatDoctorReport(result));
      return result.ok ? 0 : 1;
    }
    console.error(usage());
    return 1;
  } catch (error) {
    console.error(`zpr-helper: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await main();
}
