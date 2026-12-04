import type {
  ArgsOf,
  ErrorCode,
  OperationName,
  RequestId,
  ResultOf,
  RpcRequestEnvelope,
  T3SendPromptResult,
} from "@zpr/contract";
import { OPERATION_NAMES, OPERATIONS } from "@zpr/contract";

export class HelperError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "HelperError";
    this.code = code;
  }
}

export function helperError(code: ErrorCode, message: string): HelperError {
  return new HelperError(code, message);
}

export function asHelperError(error: unknown): HelperError {
  if (error instanceof HelperError) return error;
  return helperError("internal", "internal error");
}

export type RpcContext = {
  requestId: RequestId;
  signal?: AbortSignal | undefined;
};

export type RpcHandler<Op extends OperationName> = (
  args: ArgsOf<Op>,
  context: RpcContext
) => Promise<ResultOf<Op>>;

export type RpcHandlers = {
  [Op in OperationName]: RpcHandler<Op>;
};

export type SendPromptExecution = Promise<T3SendPromptResult> & {
  submissionMayHaveHappened(): boolean;
};

export type HelperHandlers = Omit<RpcHandlers, "t3.sendPrompt"> & {
  "t3.sendPrompt": (args: ArgsOf<"t3.sendPrompt">, context: RpcContext) => SendPromptExecution;
};

const operationNames = new Set<string>(OPERATION_NAMES);

export function isOperationName(op: string): op is OperationName {
  return operationNames.has(op);
}

export function createRpcDispatcher(handlers: RpcHandlers) {
  return async function dispatch(request: RpcRequestEnvelope): Promise<ResultOf<OperationName>> {
    if (!isOperationName(request.op)) {
      throw helperError("unknown_op", "unknown operation");
    }

    async function dispatchTyped<Op extends OperationName>(op: Op): Promise<ResultOf<Op>> {
      const parsedArgs = OPERATIONS[op].argsSchema.safeParse(request.args);
      if (!parsedArgs.success) throw helperError("invalid_args", "invalid operation arguments");
      return handlers[op](parsedArgs.data as ArgsOf<Op>, { requestId: request.id });
    }

    switch (request.op) {
      case "system.status":
        return dispatchTyped("system.status");
      case "system.lockScreen":
        return dispatchTyped("system.lockScreen");
      case "t3.listThreads":
        return dispatchTyped("t3.listThreads");
      case "t3.sendPrompt":
        return dispatchTyped("t3.sendPrompt");
      case "t3.getReply":
        return dispatchTyped("t3.getReply");
    }
  };
}
