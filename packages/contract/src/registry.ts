import type * as z from "zod/mini";
import {
  systemLockScreenArgsSchema,
  systemLockScreenResultSchema,
} from "./operations/system-lock-screen";
import { systemStatusArgsSchema, systemStatusResultSchema } from "./operations/system-status";
import { t3GetReplyArgsSchema, t3GetReplyResultSchema } from "./operations/t3-get-reply";
import { t3ListThreadsArgsSchema, t3ListThreadsResultSchema } from "./operations/t3-list-threads";
import { t3SendPromptArgsSchema, t3SendPromptResultSchema } from "./operations/t3-send-prompt";

export const OPERATIONS = {
  "system.status": {
    argsSchema: systemStatusArgsSchema,
    resultSchema: systemStatusResultSchema,
  },
  "system.lockScreen": {
    argsSchema: systemLockScreenArgsSchema,
    resultSchema: systemLockScreenResultSchema,
  },
  "t3.listThreads": {
    argsSchema: t3ListThreadsArgsSchema,
    resultSchema: t3ListThreadsResultSchema,
  },
  "t3.sendPrompt": {
    argsSchema: t3SendPromptArgsSchema,
    resultSchema: t3SendPromptResultSchema,
  },
  "t3.getReply": {
    argsSchema: t3GetReplyArgsSchema,
    resultSchema: t3GetReplyResultSchema,
  },
} as const;

export type OperationName = keyof typeof OPERATIONS;
export type ArgsOf<Op extends OperationName> = z.infer<(typeof OPERATIONS)[Op]["argsSchema"]>;
export type ResultOf<Op extends OperationName> = z.infer<(typeof OPERATIONS)[Op]["resultSchema"]>;

export const OPERATION_NAMES = Object.keys(OPERATIONS) as OperationName[];
