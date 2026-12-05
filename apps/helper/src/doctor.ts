import fs from "node:fs";
import { createCapabilities } from "./capabilities";
import type { DoctorCheck } from "./capabilities/types";
import {
  DEFAULT_PORT,
  type HelperConfig,
  loadConfig,
  MIN_TOKEN_LENGTH,
  tokenFileMode,
} from "./config";
import { type CommandRunner, defaultCommandRunner } from "./platform/process";

export type DoctorResult = {
  ok: boolean;
  checks: DoctorCheck[];
  tailscaleHint: string;
};

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function tokenCheck(config: HelperConfig, env: Record<string, string | undefined>): DoctorCheck {
  if (env.ZPR_TOKEN !== undefined) {
    const ok = env.ZPR_TOKEN.trim().length >= MIN_TOKEN_LENGTH;
    return {
      name: "token",
      ok,
      detail: ok
        ? "ZPR_TOKEN is set and long enough"
        : `ZPR_TOKEN is shorter than ${MIN_TOKEN_LENGTH} characters`,
    };
  }
  try {
    const token = fs.readFileSync(config.tokenFile, "utf8").trim();
    const mode = tokenFileMode(config.tokenFile);
    const ok = token.length >= MIN_TOKEN_LENGTH && mode === 0o600;
    return {
      name: "token",
      ok,
      detail: ok
        ? `readable with mode 0600 (${config.tokenFile})`
        : `must be readable, at least ${MIN_TOKEN_LENGTH} characters, and mode 0600 (current mode ${mode === null ? "unreadable" : mode.toString(8)})`,
    };
  } catch (error) {
    return { name: "token", ok: false, detail: errorDetail(error) };
  }
}

/** Read-only setup checks. Never locks the screen or sends anything to T3. */
export async function runDoctor({
  argv = [],
  env = process.env,
  runner = defaultCommandRunner,
  platform,
  uid,
}: {
  argv?: readonly string[];
  env?: Record<string, string | undefined>;
  runner?: CommandRunner;
  platform?: NodeJS.Platform;
  uid?: number;
} = {}): Promise<DoctorResult> {
  const checks: DoctorCheck[] = [];
  let config: HelperConfig | null = null;

  try {
    config = loadConfig({ argv, env });
    checks.push({ name: "config", ok: true, detail: `valid (${config.configPath})` });
  } catch (error) {
    checks.push({ name: "config", ok: false, detail: errorDetail(error) });
  }

  if (config) {
    checks.push(tokenCheck(config, env));
    try {
      const capabilities = createCapabilities(config, {
        runner,
        ...(platform !== undefined ? { platform } : {}),
        ...(uid !== undefined ? { uid } : {}),
      });
      checks.push(...(await capabilities.t3.doctor()), ...(await capabilities.system.doctor()));
    } catch (error) {
      checks.push({ name: "platform", ok: false, detail: errorDetail(error) });
    }
  }

  const port = config?.port ?? DEFAULT_PORT;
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
