import type { ErrorCode, RequestId } from "@zpr/contract";
import {
  ERROR_HTTP_STATUS,
  OPERATIONS,
  PROTOCOL_VERSION,
  requestIdSchema,
  rpcRequestEnvelopeSchema,
} from "@zpr/contract";
import type { JsonLogger } from "../platform/logger";
import { createRpcDispatcher, type HelperHandlers } from "../rpc/dispatcher";
import { asHelperError, helperError } from "../rpc/errors";
import type { IdempotencyStore } from "../rpc/idempotency";
import { createIdempotentSender, type IdempotencyObservation } from "../rpc/idempotent-send";
import { withTimeout } from "../rpc/timeout";
import { authorizeRequest } from "./auth";

const OPERATION_TIMEOUT_MS = 12_000;

export type HelperHttpOptions = {
  token: string;
  maxBodyBytes: number;
  handlers: HelperHandlers;
  idempotencyStore: IdempotencyStore;
  logger: JsonLogger;
  now?: (() => number) | undefined;
  opTimeoutMs?: number | undefined;
};

export type RunningHelperServer = {
  port: number;
  hostname: string;
  stop(): Promise<void>;
};

function jsonResponse(status: number, value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function successResponse(id: RequestId, result: unknown): Response {
  return jsonResponse(200, { v: PROTOCOL_VERSION, id, ok: true, result });
}

function errorResponse(id: string | null, code: ErrorCode, message: string): Response {
  return jsonResponse(ERROR_HTTP_STATUS[code], {
    v: PROTOCOL_VERSION,
    id,
    ok: false,
    error: { code, message },
  });
}

async function readBody(request: Request, maxBytes: number): Promise<string> {
  const lengthHeader = request.headers.get("content-length");
  if (lengthHeader !== null) {
    const length = Number(lengthHeader);
    if (!Number.isInteger(length) || length < 0) {
      throw helperError("bad_request", "invalid content length");
    }
    if (length > maxBytes) throw helperError("too_large", "request body is too large");
  }
  if (request.body === null) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      size += value.byteLength;
      if (size > maxBytes) throw helperError("too_large", "request body is too large");
      chunks.push(value);
    }
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function captureLogFields(parsed: unknown): { id?: string | undefined; op?: string | undefined } {
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const record = parsed as Record<string, unknown>;
  const id =
    typeof record.id === "string" && requestIdSchema.safeParse(record.id).success
      ? record.id
      : undefined;
  const op = typeof record.op === "string" && record.op in OPERATIONS ? record.op : undefined;
  return {
    ...(id !== undefined ? { id } : {}),
    ...(op !== undefined ? { op } : {}),
  };
}

export function createHelperFetchHandler(
  options: HelperHttpOptions
): (request: Request) => Promise<Response> {
  const now = options.now ?? (() => Date.now());
  const opTimeoutMs = options.opTimeoutMs ?? OPERATION_TIMEOUT_MS;
  const dispatch = createRpcDispatcher(options.handlers);
  const sendWithIdempotency = createIdempotentSender({
    send: options.handlers["t3.sendPrompt"],
    store: options.idempotencyStore,
    now,
    opTimeoutMs,
  });

  async function handleRpc(request: Request): Promise<Response> {
    let response: Response;
    let outcome: string;
    let logFields: { id?: string | undefined; op?: string | undefined } = {};
    const observation: IdempotencyObservation = {};

    try {
      if (!authorizeRequest(request, options.token)) {
        response = errorResponse(null, "unauthorized", "unauthorized");
        outcome = "unauthorized";
      } else {
        const contentType = request.headers.get("content-type") ?? "";
        if (!contentType.toLowerCase().startsWith("application/json")) {
          throw helperError("bad_request", "content type must be application/json");
        }

        const bodyText = await readBody(request, options.maxBodyBytes);
        let parsedBody: unknown;
        try {
          parsedBody = JSON.parse(bodyText);
        } catch {
          throw helperError("bad_request", "request body must be valid JSON");
        }
        logFields = captureLogFields(parsedBody);

        const parsedEnvelope = rpcRequestEnvelopeSchema.safeParse(parsedBody);
        if (!parsedEnvelope.success) throw helperError("bad_request", "invalid RPC envelope");
        const rpcRequest = parsedEnvelope.data;
        logFields = {
          id: rpcRequest.id,
          op: rpcRequest.op in OPERATIONS ? rpcRequest.op : undefined,
        };

        let result: unknown;
        if (rpcRequest.op === "t3.sendPrompt") {
          result = await sendWithIdempotency(rpcRequest, observation);
        } else {
          result = await withTimeout(dispatch(rpcRequest), opTimeoutMs);
        }
        response = successResponse(rpcRequest.id, result);
        outcome = "ok";
      }
    } catch (error) {
      const exposed = asHelperError(error);
      const id = logFields.id ?? null;
      response = errorResponse(id, exposed.code, exposed.message);
      outcome = exposed.code;
    }

    options.logger.log({
      time: new Date(now()).toISOString(),
      ...logFields,
      outcome,
      ...(observation.outcome !== undefined ? { idempotency: observation.outcome } : {}),
    });
    return response;
  }

  return async function fetchHandler(request: Request): Promise<Response> {
    try {
      const path = new URL(request.url).pathname;
      if (request.method === "GET" && path === "/v1/health") {
        return jsonResponse(200, { ok: true });
      }
      if (request.method === "POST" && path === "/v1/rpc") {
        return await handleRpc(request);
      }
      return jsonResponse(404, { error: "not found" });
    } catch {
      return errorResponse(null, "internal", "internal error");
    }
  };
}

export function startHelperServer({
  hostname,
  port,
  ...options
}: HelperHttpOptions & { hostname: string; port: number }): RunningHelperServer {
  const server = Bun.serve({
    hostname,
    port,
    fetch: createHelperFetchHandler(options),
  });
  return {
    port: server.port ?? port,
    hostname,
    stop: () => server.stop(),
  };
}
