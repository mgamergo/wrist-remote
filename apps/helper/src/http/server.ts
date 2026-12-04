import crypto from "node:crypto";
import type {
  ErrorCode,
  RequestId,
  RpcRequestEnvelope,
  T3SendPromptArgs,
  T3SendPromptResult,
} from "@zpr/contract";
import {
  ERROR_HTTP_STATUS,
  OPERATIONS,
  PROTOCOL_VERSION,
  requestIdSchema,
  rpcRequestEnvelopeSchema,
} from "@zpr/contract";
import type { JsonLogger } from "../platform/logger";
import {
  asHelperError,
  createRpcDispatcher,
  type HelperHandlers,
  helperError,
  type SendPromptExecution,
} from "../rpc/dispatcher";
import type { IdempotencyStore, StoredSendOutcome, StoredSendRecord } from "../rpc/idempotency";
import { authorizeRequest } from "./auth";

const OPERATION_TIMEOUT_MS = 12_000;
const DELIVERY_UNKNOWN_MESSAGE = "Delivery unknown — check the thread before resending";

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

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(helperError("timeout", "operation timed out")), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function replayOutcome(outcome: StoredSendOutcome): Promise<T3SendPromptResult> {
  if (outcome.kind === "success") return Promise.resolve(outcome.result);
  return Promise.reject(helperError(outcome.code, outcome.message));
}

function sendArgsDigest(args: T3SendPromptArgs): string {
  const canonical = JSON.stringify({ threadId: args.threadId, text: args.text });
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function mismatchedRequestIdError(): never {
  throw helperError("invalid_args", "request id was already used with different arguments");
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

type IdempotencyObservation = {
  outcome?: "miss" | "cached" | "inflight" | undefined;
};

type PendingSend = Promise<T3SendPromptResult> & {
  argsDigest: string;
  submissionMayHaveHappened(): boolean;
  cancel(): void;
};

export function createHelperFetchHandler(
  options: HelperHttpOptions
): (request: Request) => Promise<Response> {
  const now = options.now ?? (() => Date.now());
  const opTimeoutMs = options.opTimeoutMs ?? OPERATION_TIMEOUT_MS;
  const dispatch = createRpcDispatcher(options.handlers);
  const pendingSends = new Map<string, PendingSend>();

  function cachedSend(id: string): StoredSendRecord | null {
    return options.idempotencyStore.get(id, now());
  }

  async function sendWithIdempotency(
    request: RpcRequestEnvelope,
    observation: IdempotencyObservation
  ): Promise<T3SendPromptResult> {
    const parsedArgs = OPERATIONS["t3.sendPrompt"].argsSchema.safeParse(request.args);
    if (!parsedArgs.success) throw helperError("invalid_args", "invalid operation arguments");
    const argsDigest = sendArgsDigest(parsedArgs.data);

    const cached = cachedSend(request.id);
    if (cached) {
      observation.outcome = "cached";
      if (cached.argsDigest !== argsDigest) mismatchedRequestIdError();
      return replayOutcome(cached.outcome);
    }

    let pending = pendingSends.get(request.id);
    if (pending) {
      if (pending.argsDigest !== argsDigest) mismatchedRequestIdError();
      observation.outcome = "inflight";
    } else {
      const claim = options.idempotencyStore.claim(request.id, argsDigest, now());
      if (claim.status === "existing") {
        if (claim.claim.argsDigest !== argsDigest) mismatchedRequestIdError();
        observation.outcome = "cached";
        return replayOutcome({
          kind: "error",
          code: "delivery_unknown",
          message: DELIVERY_UNKNOWN_MESSAGE,
        });
      }

      observation.outcome = "miss";
      const abortController = new AbortController();
      const execution: SendPromptExecution = options.handlers["t3.sendPrompt"](parsedArgs.data, {
        requestId: request.id,
        signal: abortController.signal,
      });
      const submissionMayHaveHappened = execution.submissionMayHaveHappened.bind(execution);
      const recordDeliveryUnknown = (message: string): void => {
        try {
          options.idempotencyStore.completeClaim(
            request.id,
            argsDigest,
            {
              kind: "error",
              code: "delivery_unknown",
              message,
            },
            now()
          );
        } catch {
          // A failed outcome write must not clear the durable claim; replays then stay conservative.
        }
      };

      const tracked = (async (): Promise<T3SendPromptResult> => {
        let result: T3SendPromptResult;
        try {
          result = await execution;
        } catch (error) {
          const exposed = asHelperError(error);
          if (exposed.code === "t3_unavailable" || exposed.code === "not_found") {
            options.idempotencyStore.clearClaim(request.id, argsDigest);
            throw error;
          }
          if (exposed.code !== "delivery_unknown" && !submissionMayHaveHappened()) throw error;

          const deliveryUnknown =
            exposed.code === "delivery_unknown"
              ? exposed
              : helperError("delivery_unknown", DELIVERY_UNKNOWN_MESSAGE);
          recordDeliveryUnknown(deliveryUnknown.message);
          throw deliveryUnknown;
        }

        const existing = cachedSend(request.id);
        if (existing) {
          if (existing.argsDigest !== argsDigest) {
            throw helperError("internal", "internal error");
          }
          return replayOutcome(existing.outcome);
        }
        options.idempotencyStore.completeClaim(
          request.id,
          argsDigest,
          { kind: "success", result },
          now()
        );
        return result;
      })();

      pending = Object.assign(tracked, {
        argsDigest,
        submissionMayHaveHappened,
        cancel: () => abortController.abort(),
      });
      pendingSends.set(request.id, pending);
      pending.then(
        () => pendingSends.delete(request.id),
        () => pendingSends.delete(request.id)
      );
    }

    try {
      return await withTimeout(pending, opTimeoutMs);
    } catch (error) {
      const exposed = asHelperError(error);
      if (exposed.code === "timeout") {
        pending.cancel();
      }
      if (exposed.code === "timeout" && pending.submissionMayHaveHappened()) {
        const existing = cachedSend(request.id);
        if (existing) {
          if (existing.argsDigest !== argsDigest) mismatchedRequestIdError();
          return replayOutcome(existing.outcome);
        }
        const outcome: StoredSendOutcome = {
          kind: "error",
          code: "delivery_unknown",
          message: DELIVERY_UNKNOWN_MESSAGE,
        };
        try {
          options.idempotencyStore.completeClaim(request.id, argsDigest, outcome, now());
        } catch {
          // Keep the durable claim when the outcome cannot be recorded.
        }
        return replayOutcome(outcome);
      }
      throw error;
    }
  }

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
