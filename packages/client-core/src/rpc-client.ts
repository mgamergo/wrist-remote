import type { RequestId, RpcRequestEnvelope } from "@zpr/contract/envelope";
import {
  PROTOCOL_VERSION,
  requestIdSchema,
  rpcResponseEnvelopeSchema,
} from "@zpr/contract/envelope";
import type { ErrorCode } from "@zpr/contract/errors";
import type { ArgsOf, OperationName, ResultOf } from "@zpr/contract/registry";
import { OPERATIONS } from "@zpr/contract/registry";
import type { ClientErrorCode } from "./messages";
import { errorMessage } from "./messages";
import { generateRequestId } from "./request-id";
import type { Transport } from "./transport";

const PRE_ENVELOPE_ERROR_ID = "invalid_request";

export type RpcFailureCode = ErrorCode | Extract<ClientErrorCode, "network" | "bad_response">;

export type RpcFailure<Op extends OperationName = OperationName> = {
  ok: false;
  id: RequestId;
  op: Op;
  error: {
    code: RpcFailureCode;
    message: string;
  };
};

export type RpcSuccess<Op extends OperationName = OperationName> = {
  ok: true;
  id: RequestId;
  op: Op;
  result: ResultOf<Op>;
};

export type RpcResult<Op extends OperationName = OperationName> = RpcSuccess<Op> | RpcFailure<Op>;

export type CallOptions = {
  requestId?: string | undefined;
};

function failure<Op extends OperationName>(
  id: RequestId,
  op: Op,
  code: RpcFailureCode,
  message = errorMessage(code)
): RpcFailure<Op> {
  return { ok: false, id, op, error: { code, message } };
}

export class RpcClient {
  readonly #transport: Transport;

  constructor(transport: Transport) {
    if (!transport || typeof transport.send !== "function") {
      throw new TypeError("RpcClient requires a transport with a send method");
    }
    this.#transport = transport;
  }

  async call<Op extends OperationName>(
    op: Op,
    args: ArgsOf<Op>,
    options: CallOptions = {}
  ): Promise<RpcResult<Op>> {
    const operation = OPERATIONS[op] as (typeof OPERATIONS)[Op] | undefined;
    if (!operation) {
      throw new TypeError(`unknown operation: ${String(op)}`);
    }

    const id = options.requestId ?? generateRequestId();
    if (!requestIdSchema.safeParse(id).success) {
      throw new TypeError("requestId must be 1-64 characters of [A-Za-z0-9_-]");
    }

    const parsedArgs = operation.argsSchema.safeParse(args);
    if (!parsedArgs.success) {
      throw new TypeError(`invalid arguments for ${op}`);
    }

    const request: RpcRequestEnvelope = {
      v: PROTOCOL_VERSION,
      id,
      op,
      args: parsedArgs.data as RpcRequestEnvelope["args"],
    };

    let response: unknown;
    try {
      response = await this.#transport.send(request);
    } catch {
      return failure(id, op, "network");
    }

    const envelope = rpcResponseEnvelopeSchema.safeParse(response);
    const preEnvelopeError =
      envelope.success && !envelope.data.ok && envelope.data.id === PRE_ENVELOPE_ERROR_ID;
    if (!envelope.success || (envelope.data.id !== id && !preEnvelopeError)) {
      return failure(id, op, "bad_response");
    }

    if (!envelope.data.ok) {
      return {
        ok: false,
        id,
        op,
        error: {
          code: envelope.data.error.code,
          message: envelope.data.error.message,
        },
      };
    }

    const result = operation.resultSchema.safeParse(envelope.data.result);
    if (!result.success) {
      return failure(id, op, "bad_response");
    }

    if (op === "t3.sendPrompt") {
      const sendArgs = parsedArgs.data as ArgsOf<"t3.sendPrompt">;
      const sendResult = result.data as ResultOf<"t3.sendPrompt">;
      if (sendResult.threadId !== sendArgs.threadId) {
        return failure(id, op, "bad_response");
      }
    }

    return { ok: true, id, op, result: result.data as ResultOf<Op> };
  }
}
