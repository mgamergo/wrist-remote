import { errorMessage } from "@zpr/client-core/messages";
import type { RequestId, RpcResponseEnvelope } from "@zpr/contract/envelope";
import {
  PROTOCOL_VERSION,
  rpcRequestEnvelopeSchema,
  rpcResponseEnvelopeSchema,
} from "@zpr/contract/envelope";
import type { ErrorCode } from "@zpr/contract/errors";
import type { ArgsOf, OperationName, ResultOf } from "@zpr/contract/registry";
import { OPERATIONS } from "@zpr/contract/registry";
import { isValidHelperEndpoint } from "../transport/endpoint";
import type { ZeppFetchImpl } from "../transport/zepp-fetch-transport";
import { createZeppFetchTransport } from "../transport/zepp-fetch-transport";

export type SideFailureCode = ErrorCode | "network" | "bad_response" | "not_configured";

export type SideRpcErrorEnvelope = {
  v: typeof PROTOCOL_VERSION;
  id: RequestId | null;
  ok: false;
  error: { code: SideFailureCode; message: string };
};

export type SideRpcResponse = RpcResponseEnvelope | SideRpcErrorEnvelope;

export type SideSettings = {
  getItem(key: string): unknown;
};

export type SideRpcHandlerOptions = {
  settings: SideSettings;
  fetchImpl: ZeppFetchImpl;
  timeoutMs?: number;
};

function failure(
  id: RequestId | null,
  code: SideFailureCode,
  message = errorMessage(code)
): SideRpcErrorEnvelope {
  return { v: PROTOCOL_VERSION, id, ok: false, error: { code, message } };
}

function settingString(settings: SideSettings, key: string): string {
  const value: unknown = settings.getItem(key);
  return typeof value === "string" ? value.trim() : "";
}

function isOperationName(op: string): op is OperationName {
  return Object.keys(OPERATIONS).indexOf(op) >= 0;
}

function scrubMessageText(message: string, secret: string): string {
  return secret.length > 0 ? message.split(secret).join("[redacted]") : message;
}

function scrubEnvelopeMessage(envelope: RpcResponseEnvelope, secret: string): RpcResponseEnvelope {
  if (envelope.ok) return envelope;
  return {
    ...envelope,
    error: { ...envelope.error, message: scrubMessageText(envelope.error.message, secret) },
  };
}

function envelopeCorrelates(envelope: RpcResponseEnvelope, requestId: RequestId): boolean {
  if (envelope.ok) return envelope.id === requestId;
  return envelope.id === requestId || envelope.id === null;
}

function validOperationResult(op: OperationName, args: unknown, result: unknown): boolean {
  const parsedResult = OPERATIONS[op].resultSchema.safeParse(result);
  if (!parsedResult.success) return false;
  if (op === "t3.sendPrompt") {
    const sendArgs = args as ArgsOf<"t3.sendPrompt">;
    const sendResult = parsedResult.data as ResultOf<"t3.sendPrompt">;
    return sendResult.threadId === sendArgs.threadId;
  }
  return true;
}

export function createSideRpcHandler(
  options: SideRpcHandlerOptions
): (input: unknown) => Promise<SideRpcResponse> {
  return async (input: unknown): Promise<SideRpcResponse> => {
    const parsed = rpcRequestEnvelopeSchema.safeParse(input);
    if (!parsed.success) {
      return failure(null, "bad_response");
    }

    const request = parsed.data;
    if (!isOperationName(request.op)) {
      return failure(request.id, "bad_response");
    }
    const op = request.op;

    const parsedArgs = OPERATIONS[op].argsSchema.safeParse(request.args);
    if (!parsedArgs.success) {
      return failure(request.id, "invalid_args");
    }

    const endpoint = settingString(options.settings, "endpoint");
    const token = settingString(options.settings, "token");
    if (!isValidHelperEndpoint(endpoint) || token.length < 32) {
      return failure(request.id, "not_configured");
    }

    let response: unknown;
    try {
      const transport = createZeppFetchTransport({
        endpoint,
        token,
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs ?? 20_000,
      });
      response = await transport.send({ ...request, args: parsedArgs.data });
    } catch {
      return failure(request.id, "network");
    }

    const envelope = rpcResponseEnvelopeSchema.safeParse(response);
    if (!envelope.success || !envelopeCorrelates(envelope.data, request.id)) {
      return failure(request.id, "bad_response");
    }
    if (envelope.data.ok && !validOperationResult(op, parsedArgs.data, envelope.data.result)) {
      return failure(request.id, "bad_response");
    }
    return scrubEnvelopeMessage(envelope.data, token);
  };
}
