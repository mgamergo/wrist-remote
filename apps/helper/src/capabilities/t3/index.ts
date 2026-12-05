import type {
  T3GetReplyArgs,
  T3GetReplyResult,
  T3ListThreadsResult,
  T3SendPromptArgs,
} from "@zpr/contract";
import type { CommandRunner } from "../../platform/process";
import type { RpcContext, SendPromptExecution } from "../../rpc/dispatcher";
import { helperError } from "../../rpc/errors";
import type { DoctorCheck } from "../types";
import { createT3CliCapability } from "./cli";

/**
 * Agent-thread integration behind the `t3.*` operations. The helper ships one
 * implementation that drives the T3 CLI (`cli.ts`); another transport to T3
 * implements this interface and is selected in `createT3Capability`.
 */
export type T3Capability = {
  listThreads(): Promise<T3ListThreadsResult>;
  /** Must report `submissionMayHaveHappened()` truthfully; idempotency depends on it. */
  sendPrompt(args: T3SendPromptArgs, context?: RpcContext): SendPromptExecution;
  getReply(args: T3GetReplyArgs): Promise<T3GetReplyResult>;
  doctor(): Promise<DoctorCheck[]>;
};

export type T3Settings = {
  bin: string;
  project: string;
  threadAllowlist?: readonly string[] | undefined;
};

const NOT_CONFIGURED = "T3 integration is not configured";

function notConfigured(): never {
  throw helperError("t3_unavailable", NOT_CONFIGURED);
}

/** Used when `t3Project` is unset: `system.*` keeps working and `t3.*` fails before any side effect. */
export const disabledT3Capability: T3Capability = {
  listThreads: async () => notConfigured(),
  getReply: async () => notConfigured(),
  sendPrompt: () =>
    Object.assign((async () => notConfigured())(), { submissionMayHaveHappened: () => false }),
  doctor: async () => [{ name: "t3", ok: true, detail: "disabled (set t3Project to enable)" }],
};

export function createT3Capability(
  settings: T3Settings | undefined,
  runner: CommandRunner
): T3Capability {
  if (settings === undefined) return disabledT3Capability;
  return createT3CliCapability({
    runner,
    t3Bin: settings.bin,
    project: settings.project,
    allowlist: settings.threadAllowlist,
  });
}
