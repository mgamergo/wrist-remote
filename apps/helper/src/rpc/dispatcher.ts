import type {
  ArgsOf,
  OperationName,
  RequestId,
  ResultOf,
  RpcRequestEnvelope,
  T3SendPromptResult,
} from "@zpr/contract";
import { OPERATION_NAMES, OPERATIONS } from "@zpr/contract";
import { helperError } from "./errors";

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

/**
 * A send that also reports whether the prompt may already have reached the backend.
 * The idempotency layer uses this to decide between clearing a claim and recording
 * `delivery_unknown` when the send fails or times out.
 */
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

export function parseArgs<Op extends OperationName>(op: Op, args: unknown): ArgsOf<Op> {
  const parsed = OPERATIONS[op].argsSchema.safeParse(args);
  if (!parsed.success) throw helperError("invalid_args", "invalid operation arguments");
  return parsed.data as ArgsOf<Op>;
}

export function createRpcDispatcher(handlers: RpcHandlers) {
  async function dispatchTyped<Op extends OperationName>(
    op: Op,
    request: RpcRequestEnvelope
  ): Promise<ResultOf<Op>> {
    return handlers[op](parseArgs(op, request.args), { requestId: request.id });
  }

  return async function dispatch(request: RpcRequestEnvelope): Promise<ResultOf<OperationName>> {
    if (!isOperationName(request.op)) {
      throw helperError("unknown_op", "unknown operation");
    }
    return dispatchTyped(request.op, request);
  };
}
