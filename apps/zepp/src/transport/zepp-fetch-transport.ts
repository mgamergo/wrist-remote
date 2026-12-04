import { errorMessage } from "@zpr/client-core/messages";
import type { Transport } from "@zpr/client-core/transport";
import type { RpcRequestEnvelope } from "@zpr/contract/envelope";
import { PROTOCOL_VERSION } from "@zpr/contract/envelope";
import { normalizeEndpoint } from "./endpoint";

export type ZeppFetchRequest = {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeout?: number;
};

export type ZeppFetchImpl = (request: ZeppFetchRequest) => Promise<unknown>;

export type ZeppFetchTransportOptions = {
  endpoint: string;
  token: string;
  fetchImpl: ZeppFetchImpl;
  timeoutMs?: number;
};

function zeppResponseBody(response: unknown): unknown {
  if (typeof response === "object" && response !== null && "body" in response) {
    return (response as { body?: unknown }).body;
  }
  return response;
}

export function parseZeppFetchBody(body: unknown): unknown {
  if (typeof body !== "string") return body;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}

export function createZeppFetchTransport(options: ZeppFetchTransportOptions): Transport {
  const endpoint = normalizeEndpoint(options.endpoint);
  if (!endpoint) throw new TypeError("endpoint must be a valid https URL");
  if (options.token.length === 0) throw new TypeError("token is required");
  const timeoutMs = options.timeoutMs ?? 20_000;

  return {
    async send(request: RpcRequestEnvelope): Promise<unknown> {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<"timeout">((resolve) => {
        timeoutId = setTimeout(() => resolve("timeout"), timeoutMs);
      });
      const fetchResult = options.fetchImpl({
        url: `${endpoint}/v1/rpc`,
        method: "POST",
        headers: {
          authorization: `Bearer ${options.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(request),
      });

      const winner = await Promise.race([
        fetchResult.then((response) => ({ kind: "response" as const, response })),
        timeout,
      ]);
      if (timeoutId !== undefined) clearTimeout(timeoutId);

      if (winner === "timeout") {
        return {
          v: PROTOCOL_VERSION,
          id: request.id,
          ok: false,
          error: { code: "timeout", message: errorMessage("timeout") },
        };
      }
      return parseZeppFetchBody(zeppResponseBody(winner.response));
    },
  };
}
