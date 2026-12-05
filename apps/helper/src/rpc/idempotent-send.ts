import crypto from "node:crypto";
import type { RpcRequestEnvelope, T3SendPromptArgs, T3SendPromptResult } from "@zpr/contract";
import { type HelperHandlers, parseArgs, type SendPromptExecution } from "./dispatcher";
import { asHelperError, helperError } from "./errors";
import type { IdempotencyStore, StoredSendOutcome, StoredSendRecord } from "./idempotency";
import { withTimeout } from "./timeout";

const DELIVERY_UNKNOWN_MESSAGE = "Delivery unknown — check the thread before resending";

export type IdempotencyObservation = {
  outcome?: "miss" | "cached" | "inflight" | undefined;
};

export type IdempotentSenderOptions = {
  send: HelperHandlers["t3.sendPrompt"];
  store: IdempotencyStore;
  now: () => number;
  opTimeoutMs: number;
};

export type IdempotentSender = (
  request: RpcRequestEnvelope,
  observation: IdempotencyObservation
) => Promise<T3SendPromptResult>;

type PendingSend = Promise<T3SendPromptResult> & {
  argsDigest: string;
  submissionMayHaveHappened(): boolean;
  cancel(): void;
};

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

/**
 * Wraps `t3.sendPrompt` so one request id reaches the backend at most once.
 * See docs/architecture.md ("Request lifecycle") for the state machine.
 */
export function createIdempotentSender({
  send,
  store,
  now,
  opTimeoutMs,
}: IdempotentSenderOptions): IdempotentSender {
  const pendingSends = new Map<string, PendingSend>();

  function cachedSend(id: string): StoredSendRecord | null {
    return store.get(id);
  }

  function recordDeliveryUnknown(id: string, argsDigest: string, message: string): void {
    try {
      store.completeClaim(
        id,
        argsDigest,
        { kind: "error", code: "delivery_unknown", message },
        now()
      );
    } catch {
      // A failed outcome write must not clear the durable claim; replays then stay conservative.
    }
  }

  function startSend(
    request: RpcRequestEnvelope,
    args: T3SendPromptArgs,
    argsDigest: string
  ): PendingSend {
    const abortController = new AbortController();
    const execution: SendPromptExecution = send(args, {
      requestId: request.id,
      signal: abortController.signal,
    });
    const submissionMayHaveHappened = execution.submissionMayHaveHappened.bind(execution);

    const tracked = (async (): Promise<T3SendPromptResult> => {
      let result: T3SendPromptResult;
      try {
        result = await execution;
      } catch (error) {
        const exposed = asHelperError(error);
        if (exposed.code === "t3_unavailable" || exposed.code === "not_found") {
          store.clearClaim(request.id, argsDigest);
          throw error;
        }
        if (exposed.code !== "delivery_unknown" && !submissionMayHaveHappened()) throw error;

        const deliveryUnknown =
          exposed.code === "delivery_unknown"
            ? exposed
            : helperError("delivery_unknown", DELIVERY_UNKNOWN_MESSAGE);
        recordDeliveryUnknown(request.id, argsDigest, deliveryUnknown.message);
        throw deliveryUnknown;
      }

      const existing = cachedSend(request.id);
      if (existing) {
        if (existing.argsDigest !== argsDigest) throw helperError("internal", "internal error");
        return replayOutcome(existing.outcome);
      }
      store.completeClaim(request.id, argsDigest, { kind: "success", result }, now());
      return result;
    })();

    const pending: PendingSend = Object.assign(tracked, {
      argsDigest,
      submissionMayHaveHappened,
      cancel: () => abortController.abort(),
    });
    pendingSends.set(request.id, pending);
    const forget = () => pendingSends.delete(request.id);
    pending.then(forget, forget);
    return pending;
  }

  return async function sendWithIdempotency(request, observation) {
    const args = parseArgs("t3.sendPrompt", request.args);
    const argsDigest = sendArgsDigest(args);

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
      const claim = store.claim(request.id, argsDigest, now());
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
      pending = startSend(request, args, argsDigest);
    }

    try {
      return await withTimeout(pending, opTimeoutMs);
    } catch (error) {
      const exposed = asHelperError(error);
      if (exposed.code !== "timeout") throw error;
      pending.cancel();
      if (!pending.submissionMayHaveHappened()) throw error;

      const existing = cachedSend(request.id);
      if (existing) {
        if (existing.argsDigest !== argsDigest) mismatchedRequestIdError();
        return replayOutcome(existing.outcome);
      }
      recordDeliveryUnknown(request.id, argsDigest, DELIVERY_UNKNOWN_MESSAGE);
      return replayOutcome({
        kind: "error",
        code: "delivery_unknown",
        message: DELIVERY_UNKNOWN_MESSAGE,
      });
    }
  };
}
