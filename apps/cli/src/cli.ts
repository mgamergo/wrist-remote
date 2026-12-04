import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createHttpTransport,
  errorMessage,
  type FetchLike,
  formatUptime,
  generateRequestId,
  RpcClient,
  type RpcResult,
} from "@zpr/client-core";
import { type OperationName, type ResultOf, t3SendPromptArgsSchema } from "@zpr/contract";

export type CliCommand =
  | { name: "status" }
  | { name: "lock" }
  | { name: "threads" }
  | { name: "send"; threadId: string; text: string }
  | { name: "reply"; threadId: string }
  | { name: "help" };

export type ParsedCli = {
  command: CliCommand;
  url: string;
  tokenFile?: string | undefined;
  json: boolean;
};

export type CliIO = {
  stdout(line: string): void;
  stderr(line: string): void;
};

export type CliDependencies = {
  env?: Record<string, string | undefined>;
  fetch?: FetchLike;
  io?: CliIO;
  retryDelayMs?: number;
};

const DEFAULT_URL = "http://127.0.0.1:8787";

export function usage(): string {
  return [
    "usage:",
    "  zpr status [--url <url>] [--token-file <path>] [--json]",
    "  zpr lock [--url <url>] [--token-file <path>] [--json]",
    "  zpr threads [--url <url>] [--token-file <path>] [--json]",
    "  zpr send <threadId> <text> [--url <url>] [--token-file <path>] [--json]",
    "  zpr reply <threadId> [--url <url>] [--token-file <path>] [--json]",
  ].join("\n");
}

function defaultTokenFile(env: Record<string, string | undefined>): string {
  const configHome =
    env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.length > 0
      ? env.XDG_CONFIG_HOME
      : path.join(os.homedir(), ".config");
  return path.join(configHome, "zepp-pc-remote", "token");
}

function expandHome(value: string): string {
  if (value === "~") return os.homedir();
  if (value.startsWith("~/")) return path.join(os.homedir(), value.slice(2));
  return value;
}

export function parseCliArgs(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env
): ParsedCli {
  let url = DEFAULT_URL;
  let tokenFile: string | undefined;
  let json = false;
  const positional: string[] = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--json") {
      json = true;
    } else if (arg === "--url") {
      const value = argv[index + 1];
      if (!value) throw new Error("--url requires a value");
      url = value;
      index += 1;
    } else if (arg === "--token-file") {
      const value = argv[index + 1];
      if (!value) throw new Error("--token-file requires a path");
      tokenFile = value;
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      positional.push("help");
    } else if (typeof arg === "string" && arg.startsWith("--")) {
      throw new Error(`unknown argument: ${arg}`);
    } else if (typeof arg === "string") {
      positional.push(arg);
    }
  }

  const [name, ...rest] = positional;
  let command: CliCommand;
  if (name === "status" && rest.length === 0) command = { name: "status" };
  else if (name === "lock" && rest.length === 0) command = { name: "lock" };
  else if (name === "threads" && rest.length === 0) command = { name: "threads" };
  else if (name === "reply" && rest.length === 1 && rest[0])
    command = { name: "reply", threadId: rest[0] };
  else if (name === "send" && rest.length >= 2 && rest[0]) {
    const [threadId, ...textParts] = rest;
    if (!threadId) throw new Error("send requires a thread id");
    command = { name: "send", threadId, text: textParts.join(" ") };
  } else if (name === "help" || name === undefined) command = { name: "help" };
  else throw new Error(`invalid command\n${usage()}`);

  return {
    command,
    url,
    tokenFile: tokenFile ?? defaultTokenFile(env),
    json,
  };
}

function loadToken(parsed: ParsedCli, env: Record<string, string | undefined>): string {
  const token =
    env.ZPR_TOKEN !== undefined
      ? env.ZPR_TOKEN.trim()
      : parsed.tokenFile
        ? fs.readFileSync(expandHome(parsed.tokenFile), "utf8").trim()
        : "";
  if (token.length < 32) {
    throw new Error(
      "token is missing or shorter than 32 characters (set ZPR_TOKEN or use --token-file)"
    );
  }
  return token;
}

function defaultIO(): CliIO {
  return {
    stdout: (line) => process.stdout.write(`${line}\n`),
    stderr: (line) => process.stderr.write(`${line}\n`),
  };
}

function emitResult<Op extends OperationName>(
  result: RpcResult<Op>,
  json: boolean,
  format: (result: ResultOf<Op>) => string,
  io: CliIO
): number {
  if (json) {
    io.stdout(JSON.stringify(result));
  } else if (result.ok) {
    io.stdout(format(result.result));
  } else {
    io.stderr(`Error: ${result.error.message || errorMessage(result.error.code)}`);
  }
  return result.ok ? 0 : 1;
}

function formatThreads(result: ResultOf<"t3.listThreads">): string {
  if (result.threads.length === 0) return "No threads";
  return result.threads
    .map((thread) => {
      const updated = thread.updatedAt === null ? "no update time" : thread.updatedAt;
      return `${thread.id}\t${thread.status}\t${thread.title}\t${updated}`;
    })
    .join("\n");
}

function formatStatus(result: ResultOf<"system.status">): string {
  const battery =
    result.battery === null
      ? "battery: none"
      : `battery: ${result.battery.percent}%${result.battery.charging ? " (charging)" : ""}`;
  return [
    `host: ${result.hostname}`,
    `uptime: ${formatUptime(result.uptimeSec)}`,
    `load: ${result.loadAvg.map((value) => value.toFixed(2)).join(" ")}`,
    `memory: ${result.memory.availableMB} MB available / ${result.memory.totalMB} MB`,
    battery,
    `time: ${result.time}`,
  ].join("\n");
}

function delay(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callSendWithStableId(
  client: RpcClient,
  args: { threadId: string; text: string },
  retryDelayMs: number
): Promise<RpcResult<"t3.sendPrompt">> {
  const requestId = generateRequestId();
  let result = await client.call("t3.sendPrompt", args, { requestId });
  const ambiguous = (value: RpcResult<"t3.sendPrompt">) =>
    !value.ok &&
    (value.error.code === "network" ||
      value.error.code === "timeout" ||
      value.error.code === "bad_response");
  if (!ambiguous(result)) return result;
  await delay(retryDelayMs);
  result = await client.call("t3.sendPrompt", args, { requestId });
  if (ambiguous(result) && !result.ok) {
    return {
      ok: false,
      id: result.id,
      op: "t3.sendPrompt",
      error: {
        code: "delivery_unknown",
        message: "Delivery unknown — check the thread before resending",
      },
    };
  }
  return result;
}

function inputErrorOutput(message: string, json: boolean, io: CliIO): number {
  if (json) {
    io.stdout(JSON.stringify({ ok: false, error: { code: "invalid_args", message } }));
  } else {
    io.stderr(`Error: ${message}`);
  }
  return 1;
}

function configurationErrorOutput(error: unknown, json: boolean, io: CliIO): number {
  const message = error instanceof Error ? error.message : String(error);
  if (json) {
    io.stdout(JSON.stringify({ ok: false, error: { code: "not_configured", message } }));
  } else {
    io.stderr(`Error: ${message}`);
  }
  return 1;
}

export async function runCli(
  argv: readonly string[] = process.argv.slice(2),
  dependencies: CliDependencies = {}
): Promise<number> {
  const env = dependencies.env ?? process.env;
  const io = dependencies.io ?? defaultIO();
  let parsed: ParsedCli;
  try {
    parsed = parseCliArgs(argv, env);
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    return 2;
  }

  if (parsed.command.name === "help") {
    io.stdout(usage());
    return 0;
  }

  let client: RpcClient;
  try {
    client = new RpcClient(
      createHttpTransport({
        endpoint: parsed.url,
        token: loadToken(parsed, env),
        fetch: dependencies.fetch ?? fetch,
        timeoutMs: 10_000,
      })
    );
  } catch (error) {
    return configurationErrorOutput(error, parsed.json, io);
  }

  switch (parsed.command.name) {
    case "status":
      return emitResult(await client.call("system.status", {}), parsed.json, formatStatus, io);
    case "lock":
      return emitResult(
        await client.call("system.lockScreen", {}),
        parsed.json,
        () => "Locked",
        io
      );
    case "threads":
      return emitResult(await client.call("t3.listThreads", {}), parsed.json, formatThreads, io);
    case "send": {
      const args = { threadId: parsed.command.threadId, text: parsed.command.text };
      if (!t3SendPromptArgsSchema.safeParse(args).success) {
        return inputErrorOutput(
          "invalid send arguments: thread id is required and prompt text must be 1-2000 characters",
          parsed.json,
          io
        );
      }
      const result = await callSendWithStableId(client, args, dependencies.retryDelayMs ?? 150);
      return emitResult(
        result,
        parsed.json,
        (send) => `Delivered to ${send.threadId} (message ${send.messageId})`,
        io
      );
    }
    case "reply":
      return emitResult(
        await client.call("t3.getReply", { threadId: parsed.command.threadId }),
        parsed.json,
        (reply) =>
          reply.reply === null
            ? `State: ${reply.state}\nNo reply yet`
            : `State: ${reply.state}\n${reply.reply.text}`,
        io
      );
  }
}
