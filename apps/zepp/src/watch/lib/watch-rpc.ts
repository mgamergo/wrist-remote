import { errorMessage } from "@zpr/client-core/messages";
import { generateRequestId } from "@zpr/client-core/request-id";
import type { Transport } from "@zpr/client-core/transport";
import type { RequestId, RpcRequestEnvelope } from "@zpr/contract/envelope";
import type { ArgsOf, OperationName, ResultOf } from "@zpr/contract/registry";

export type WatchRpcSuccess<Op extends OperationName> = {
  ok: true;
  id: RequestId;
  op: Op;
  result: ResultOf<Op>;
};

export type WatchRpcFailure<Op extends OperationName> = {
  ok: false;
  id: RequestId;
  op: Op;
  error: { code: string; message: string };
};

export type WatchRpcResult<Op extends OperationName> = WatchRpcSuccess<Op> | WatchRpcFailure<Op>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function validateArgs<Op extends OperationName>(op: Op, args: ArgsOf<Op>): void {
  switch (op) {
    case "system.status":
    case "system.lockScreen":
    case "t3.listThreads":
      return;
    case "t3.sendPrompt": {
      const sendArgs = args as ArgsOf<"t3.sendPrompt">;
      if (
        !nonEmptyString(sendArgs.threadId) ||
        sendArgs.text.length < 1 ||
        sendArgs.text.length > 2000
      ) {
        throw new TypeError("invalid t3.sendPrompt arguments");
      }
      return;
    }
    case "t3.getReply": {
      const replyArgs = args as ArgsOf<"t3.getReply">;
      if (!nonEmptyString(replyArgs.threadId)) throw new TypeError("invalid t3.getReply arguments");
      return;
    }
    default:
      throw new TypeError(`unknown operation: ${String(op)}`);
  }
}

export function buildWatchRequest<Op extends OperationName>(
  op: Op,
  args: ArgsOf<Op>,
  id: RequestId = generateRequestId()
): RpcRequestEnvelope {
  validateArgs(op, args);
  return { v: 2, id, op, args: args as RpcRequestEnvelope["args"] };
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every((key) => actual.indexOf(key) >= 0);
}

function failure<Op extends OperationName>(
  id: RequestId,
  op: Op,
  code: string
): WatchRpcFailure<Op> {
  return { ok: false, id, op, error: { code, message: errorMessage(code) } };
}

export async function callWatchRpc<Op extends OperationName>(
  transport: Transport,
  op: Op,
  args: ArgsOf<Op>,
  requestId?: RequestId
): Promise<WatchRpcResult<Op>> {
  const request = buildWatchRequest(op, args, requestId);
  let response: unknown;
  try {
    response = await transport.send(request);
  } catch {
    return failure(request.id, op, "network");
  }

  if (!isRecord(response) || response.v !== 2) {
    return failure(request.id, op, "bad_response");
  }

  if (
    response.ok === true &&
    response.id === request.id &&
    hasOnlyKeys(response, ["v", "id", "ok", "result"])
  ) {
    // The Side Service has already validated this result against the contract.
    // The watch deliberately avoids bundling zod and only checks envelope shape.
    return { ok: true, id: request.id, op, result: response.result as ResultOf<Op> };
  }

  if (
    response.ok === false &&
    (response.id === request.id || response.id === null) &&
    hasOnlyKeys(response, ["v", "id", "ok", "error"]) &&
    isRecord(response.error) &&
    hasOnlyKeys(response.error, ["code", "message"]) &&
    typeof response.error.code === "string" &&
    typeof response.error.message === "string"
  ) {
    return {
      ok: false,
      id: request.id,
      op,
      error: { code: response.error.code, message: response.error.message },
    };
  }

  return failure(request.id, op, "bad_response");
}
