import { errorMessage } from "@zpr/client-core/messages";
import type { RpcResult } from "@zpr/client-core/rpc-client";
import { RpcClient } from "@zpr/client-core/rpc-client";
import type { RequestId } from "@zpr/contract/envelope";
import { rpcRequestEnvelopeSchema } from "@zpr/contract/envelope";
import type { ErrorCode } from "@zpr/contract/errors";
import type { ArgsOf, OperationName } from "@zpr/contract/registry";
import { OPERATIONS } from "@zpr/contract/registry";
import { isValidHelperEndpoint } from "../transport/endpoint";
import type { ZeppFetchImpl } from "../transport/zepp-fetch-transport";
import { createZeppFetchTransport } from "../transport/zepp-fetch-transport";

export type SideFailureCode = ErrorCode | "network" | "bad_response" | "not_configured";

export type SideRpcSuccess = {
  ok: true;
  id: RequestId;
  op: OperationName;
  result: unknown;
};

export type SideRpcFailure = {
  ok: false;
  id: RequestId | null;
  op: OperationName | null;
  error: { code: SideFailureCode; message: string };
};

export type SideRpcResponse = SideRpcSuccess | SideRpcFailure;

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
  op: OperationName | null,
  code: SideFailureCode,
  message = errorMessage(code)
): SideRpcFailure {
  return { ok: false, id, op, error: { code, message } };
}

function settingString(settings: SideSettings, key: string): string {
  const value: unknown = settings.getItem(key);
  return typeof value === "string" ? value.trim() : "";
}

function isOperationName(op: string): op is OperationName {
  return Object.keys(OPERATIONS).indexOf(op) >= 0;
}

function scrubSecret(value: unknown, secret: string): unknown {
  if (typeof value === "string") {
    return secret.length > 0 ? value.split(secret).join("[redacted]") : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubSecret(item, secret));
  }
  if (typeof value === "object" && value !== null) {
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>)) {
      if (key.toLowerCase() === "token") continue;
      output[key] = scrubSecret((value as Record<string, unknown>)[key], secret);
    }
    return output;
  }
  return value;
}

async function callOperation(
  client: RpcClient,
  op: OperationName,
  args: unknown,
  requestId: string
): Promise<RpcResult> {
  switch (op) {
    case "system.status":
      return client.call(op, args as ArgsOf<"system.status">, { requestId });
    case "system.lockScreen":
      return client.call(op, args as ArgsOf<"system.lockScreen">, { requestId });
    case "t3.listThreads":
      return client.call(op, args as ArgsOf<"t3.listThreads">, { requestId });
    case "t3.sendPrompt":
      return client.call(op, args as ArgsOf<"t3.sendPrompt">, { requestId });
    case "t3.getReply":
      return client.call(op, args as ArgsOf<"t3.getReply">, { requestId });
  }
}

export function createSideRpcHandler(
  options: SideRpcHandlerOptions
): (input: unknown) => Promise<SideRpcResponse> {
  return async (input: unknown): Promise<SideRpcResponse> => {
    const parsed = rpcRequestEnvelopeSchema.safeParse(input);
    if (!parsed.success) {
      return failure(null, null, "bad_response");
    }

    const request = parsed.data;
    if (!isOperationName(request.op)) {
      return failure(request.id, null, "bad_response");
    }
    const op = request.op;

    const parsedArgs = OPERATIONS[op].argsSchema.safeParse(request.args);
    if (!parsedArgs.success) {
      return failure(request.id, op, "invalid_args");
    }

    const endpoint = settingString(options.settings, "endpoint");
    const token = settingString(options.settings, "token");
    if (!isValidHelperEndpoint(endpoint) || token.length === 0) {
      return failure(request.id, op, "not_configured");
    }

    try {
      const transport = createZeppFetchTransport({
        endpoint,
        token,
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs ?? 20_000,
      });
      const client = new RpcClient(transport);
      const result = await callOperation(client, op, parsedArgs.data, request.id);
      return scrubSecret(result, token) as SideRpcResponse;
    } catch {
      return failure(request.id, op, "internal");
    }
  };
}
