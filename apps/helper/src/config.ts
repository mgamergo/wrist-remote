import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import * as z from "zod/mini";

export const SESSION_ID_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;

const optionalNonEmptyString = z.optional(z.string().check(z.minLength(1)));
const configFileSchema = z.strictObject({
  listenHost: optionalNonEmptyString,
  port: z.optional(z.number().check(z.int(), z.gte(1), z.lte(65_535))),
  tokenFile: optionalNonEmptyString,
  stateFile: optionalNonEmptyString,
  t3Bin: optionalNonEmptyString,
  t3Project: z.string().check(z.minLength(1)),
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
  t3Project: string;
  t3ThreadAllowlist?: string[] | undefined;
  lockSessionId?: string | undefined;
  maxBodyBytes: number;
  configPath: string;
  allowNonLoopback: boolean;
};

export type ServeCliOptions = {
  configPath?: string | undefined;
  allowNonLoopback: boolean;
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
  const parsed: ServeCliOptions = { allowNonLoopback: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--config") {
      const value = argv[index + 1];
      if (!value) throw new Error("--config requires a path");
      parsed.configPath = value;
      index += 1;
    } else if (arg === "--allow-non-loopback") {
      parsed.allowNonLoopback = true;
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
  const listenHost = raw.listenHost ?? "127.0.0.1";
  if (!isLoopbackHost(listenHost) && !cli.allowNonLoopback) {
    throw new Error(
      "listenHost must be loopback unless --allow-non-loopback is explicitly supplied"
    );
  }

  return {
    listenHost,
    port: raw.port ?? 8787,
    tokenFile: expandHome(raw.tokenFile ?? path.join(configDir, "token"), homedir),
    stateFile: expandHome(raw.stateFile ?? path.join(stateDir, "idempotency.sqlite"), homedir),
    t3Bin: raw.t3Bin ?? "t3",
    t3Project: raw.t3Project,
    ...(raw.t3ThreadAllowlist !== undefined
      ? { t3ThreadAllowlist: [...raw.t3ThreadAllowlist] }
      : {}),
    ...(raw.lockSessionId !== undefined ? { lockSessionId: raw.lockSessionId } : {}),
    maxBodyBytes: raw.maxBodyBytes ?? 8192,
    configPath,
    allowNonLoopback: cli.allowNonLoopback,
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
  if (token.length < 32) throw new Error("token must be at least 32 characters");
  return token;
}

export function tokenFileMode(pathname: string): number | null {
  try {
    return fs.statSync(pathname).mode & 0o777;
  } catch {
    return null;
  }
}
