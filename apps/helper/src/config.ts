import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import * as z from "zod/mini";

export const MIN_TOKEN_LENGTH = 32;
export const DEFAULT_PORT = 8787;
export const SESSION_ID_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;

const optionalNonEmptyString = z.optional(z.string().check(z.minLength(1)));
const configFileSchema = z.strictObject({
  listenHost: optionalNonEmptyString,
  port: z.optional(z.number().check(z.int(), z.gte(1), z.lte(65_535))),
  tokenFile: optionalNonEmptyString,
  stateFile: optionalNonEmptyString,
  t3Bin: optionalNonEmptyString,
  t3Project: optionalNonEmptyString,
  t3ThreadAllowlist: z.optional(z.array(z.string().check(z.minLength(1)))),
  lockSessionId: z.optional(z.string().check(z.regex(SESSION_ID_PATTERN))),
  maxBodyBytes: z.optional(z.number().check(z.int(), z.gte(1), z.lte(1_048_576))),
});

export type HelperConfig = {
  listenHost: string;
  port: number;
  tokenFile: string;
  stateFile: string;
  t3Bin: string;
  /** Unset disables the T3 integration; `system.*` operations keep working. */
  t3Project?: string | undefined;
  t3ThreadAllowlist?: string[] | undefined;
  lockSessionId?: string | undefined;
  maxBodyBytes: number;
  configPath: string;
};

export type ServeCliOptions = {
  configPath?: string | undefined;
};

type Environment = Record<string, string | undefined>;

function xdgConfigHome(env: Environment, homedir: string): string {
  return env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.length > 0
    ? env.XDG_CONFIG_HOME
    : path.join(homedir, ".config");
}

function xdgStateHome(env: Environment, homedir: string): string {
  return env.XDG_STATE_HOME && env.XDG_STATE_HOME.length > 0
    ? env.XDG_STATE_HOME
    : path.join(homedir, ".local", "state");
}

export function defaultConfigPath(env: Environment = process.env, homedir = os.homedir()): string {
  return path.join(xdgConfigHome(env, homedir), "zepp-pc-remote", "config.json");
}

export function expandHome(value: string, homedir = os.homedir()): string {
  if (value === "~") return homedir;
  if (value.startsWith("~/")) return path.join(homedir, value.slice(2));
  return value;
}

export function parseServeArgs(argv: readonly string[]): ServeCliOptions {
  const parsed: ServeCliOptions = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--config") {
      const value = argv[index + 1];
      if (!value) throw new Error("--config requires a path");
      parsed.configPath = value;
      index += 1;
    } else {
      throw new Error(`unknown argument: ${String(arg)}`);
    }
  }
  return parsed;
}

export function isLoopbackHost(host: string): boolean {
  if (host === "::1" || host === "localhost") return true;
  return net.isIP(host) === 4 && host.split(".")[0] === "127";
}

function formatIssues(error: {
  issues: readonly { path: readonly unknown[]; message: string }[];
}): string {
  return error.issues
    .map((issue) => {
      const issuePath = issue.path.length > 0 ? `${issue.path.map(String).join(".")}: ` : "";
      return `${issuePath}${issue.message}`;
    })
    .join("; ");
}

export function loadConfig({
  argv = [],
  env = process.env,
  homedir = os.homedir(),
}: {
  argv?: readonly string[];
  env?: Environment;
  homedir?: string;
} = {}): HelperConfig {
  const cli = parseServeArgs(argv);
  const configDir = path.join(xdgConfigHome(env, homedir), "zepp-pc-remote");
  const stateDir = path.join(xdgStateHome(env, homedir), "zepp-pc-remote");
  const configPath = expandHome(
    cli.configPath ?? env.ZPR_CONFIG ?? path.join(configDir, "config.json"),
    homedir
  );

  let json: unknown;
  try {
    json = JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`cannot load config: ${message}`);
  }

  const parsed = configFileSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`invalid config: ${formatIssues(parsed.error)}`);
  }
  const raw = parsed.data;
  if (raw.t3Project === undefined && raw.t3ThreadAllowlist !== undefined) {
    throw new Error("invalid config: t3ThreadAllowlist requires t3Project");
  }
  const listenHost = raw.listenHost ?? "127.0.0.1";
  if (!isLoopbackHost(listenHost)) {
    throw new Error("listenHost must be loopback");
  }

  return {
    listenHost,
    port: raw.port ?? DEFAULT_PORT,
    tokenFile: expandHome(raw.tokenFile ?? path.join(configDir, "token"), homedir),
    stateFile: expandHome(raw.stateFile ?? path.join(stateDir, "idempotency.sqlite"), homedir),
    t3Bin: raw.t3Bin ?? "t3",
    ...(raw.t3Project !== undefined ? { t3Project: raw.t3Project } : {}),
    ...(raw.t3ThreadAllowlist !== undefined
      ? { t3ThreadAllowlist: [...raw.t3ThreadAllowlist] }
      : {}),
    ...(raw.lockSessionId !== undefined ? { lockSessionId: raw.lockSessionId } : {}),
    maxBodyBytes: raw.maxBodyBytes ?? 8192,
    configPath,
  };
}

export function loadToken(config: HelperConfig, env: Environment = process.env): string {
  const envToken = env.ZPR_TOKEN;
  let token: string;
  if (envToken !== undefined) {
    token = envToken.trim();
  } else {
    if (tokenFileMode(config.tokenFile) !== 0o600) {
      throw new Error("token file must have mode 0600");
    }
    token = fs.readFileSync(config.tokenFile, "utf8").trim();
  }
  if (token.length < MIN_TOKEN_LENGTH) {
    throw new Error(`token must be at least ${MIN_TOKEN_LENGTH} characters`);
  }
  return token;
}

export function tokenFileMode(pathname: string): number | null {
  try {
    return fs.statSync(pathname).mode & 0o777;
  } catch {
    return null;
  }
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
