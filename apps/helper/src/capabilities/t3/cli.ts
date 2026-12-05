import { truncate } from "@zpr/client-core";
import type { T3SendPromptResult, T3ThreadSummary } from "@zpr/contract";
import { type CommandResult, type CommandRunner, commandFailed } from "../../platform/process";
import { helperError } from "../../rpc/errors";
import type { T3Capability } from ".";
import {
  type T3CliMessage,
  t3CliSendReceiptSchema,
  t3CliShowSchema,
  t3CliThreadListSchema,
} from "./schemas";

const SPAWN_FAILURE_CODES = new Set(["ENOENT", "EACCES"]);
const CLI_TIMEOUT_MS = 10_000;
const DOCTOR_TIMEOUT_MS = 5000;
const MAX_THREADS = 20;
const MAX_TITLE_CHARS = 60;
const MAX_REPLY_CHARS = 1500;
const REPLY_HISTORY_MESSAGES = "20";
const DELIVERY_UNKNOWN_MESSAGE = "Delivery unknown — check the thread before resending";

function parseJson(stdout: string): unknown {
  try {
    return JSON.parse(stdout);
  } catch {
    return undefined;
  }
}

function unavailable(message: string): never {
  throw helperError("t3_unavailable", message);
}

function normalizeUpdatedAt(value: string | undefined): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function latestAssistantMessage(messages: T3CliMessage[]): T3CliMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "assistant" && typeof message.text === "string") return message;
  }
  return null;
}

/** Drives T3 through its CLI with fixed argv; prompt text goes over stdin only. */
export function createT3CliCapability({
  runner,
  t3Bin,
  project,
  allowlist,
}: {
  runner: CommandRunner;
  t3Bin: string;
  project: string;
  allowlist?: readonly string[] | undefined;
}): T3Capability {
  if (!project) throw new Error("t3 project is required");
  const allow = allowlist === undefined ? null : new Set(allowlist);

  async function run(args: readonly string[], input?: string): Promise<CommandResult> {
    return runner([t3Bin, ...args], { input, timeoutMs: CLI_TIMEOUT_MS });
  }

  async function listRaw(): Promise<T3ThreadSummary[]> {
    const result = await run(["thread", "list", "--project", project, "--json"]);
    if (commandFailed(result)) unavailable("could not list T3 threads");
    const parsed = t3CliThreadListSchema.safeParse(parseJson(result.stdout));
    if (!parsed.success) unavailable("unexpected T3 thread list output");

    return parsed.data
      .map((thread) => {
        const id = thread.threadId ?? thread.id ?? "";
        return {
          id,
          title: truncate(thread.title ?? "", MAX_TITLE_CHARS),
          status: thread.status ?? "unknown",
          updatedAt: normalizeUpdatedAt(thread.updatedAt),
        };
      })
      .filter((thread) => thread.id.length > 0)
      .filter((thread) => allow === null || allow.has(thread.id))
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  }

  async function requireThread(threadId: string): Promise<void> {
    if (allow !== null && !allow.has(threadId)) throw helperError("not_found", "thread not found");
    const threads = await listRaw();
    if (!threads.some((thread) => thread.id === threadId)) {
      throw helperError("not_found", "thread not found");
    }
  }

  return {
    async listThreads() {
      return { threads: (await listRaw()).slice(0, MAX_THREADS) };
    },

    sendPrompt(args, context) {
      let submissionMayHaveHappened = false;
      const promise = (async (): Promise<T3SendPromptResult> => {
        await requireThread(args.threadId);
        if (context?.signal?.aborted) {
          throw helperError("t3_unavailable", "T3 did not accept the message");
        }
        submissionMayHaveHappened = true;
        const result = await run(["thread", "send", args.threadId, "-", "--json"], args.text);
        const neverRan =
          result.spawnError !== null &&
          result.spawnError.code !== undefined &&
          SPAWN_FAILURE_CODES.has(result.spawnError.code);
        if (neverRan) throw helperError("t3_unavailable", "T3 did not accept the message");
        if (commandFailed(result)) {
          throw helperError("delivery_unknown", DELIVERY_UNKNOWN_MESSAGE);
        }

        const receipt = t3CliSendReceiptSchema.safeParse(parseJson(result.stdout));
        if (!receipt.success || receipt.data.threadId !== args.threadId) {
          throw helperError("delivery_unknown", DELIVERY_UNKNOWN_MESSAGE);
        }
        return {
          threadId: args.threadId,
          delivered: true,
          messageId: receipt.data.messageId,
        };
      })();

      return Object.assign(promise, {
        submissionMayHaveHappened: () => submissionMayHaveHappened,
      });
    },

    async getReply(args) {
      await requireThread(args.threadId);
      const result = await run([
        "thread",
        "show",
        args.threadId,
        "--json",
        "--messages",
        REPLY_HISTORY_MESSAGES,
      ]);
      if (commandFailed(result)) unavailable("could not read T3 thread");
      const parsed = t3CliShowSchema.safeParse(parseJson(result.stdout));
      if (!parsed.success) unavailable("unexpected T3 thread output");

      const latest = latestAssistantMessage(parsed.data.messages);
      return {
        threadId: args.threadId,
        state: parsed.data.thread.status ?? "unknown",
        reply: latest === null ? null : { text: truncate(latest.text ?? "", MAX_REPLY_CHARS) },
      };
    },

    async doctor() {
      const version = await runner([t3Bin, "--version"], { timeoutMs: DOCTOR_TIMEOUT_MS });
      if (commandFailed(version)) return [{ name: "t3", ok: false, detail: "t3 --version failed" }];
      const firstLine = version.stdout.trim().split("\n")[0];
      return [{ name: "t3", ok: true, detail: firstLine || "t3 --version succeeded" }];
    },
  };
}
