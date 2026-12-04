import type { RpcRequestEnvelope } from "@zpr/contract";
import type { Transport } from "./transport";

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type HttpTransportOptions = {
  endpoint: string | URL;
  token: string;
  fetch: FetchLike;
  timeoutMs?: number | undefined;
};

function endpointUrl(endpoint: string | URL): string {
  const base = endpoint.toString().replace(/\/+$/, "");
  if (base.length === 0) throw new TypeError("endpoint must be a non-empty URL");
  return `${base}/v1/rpc`;
}

export function createHttpTransport(options: HttpTransportOptions): Transport {
  if (typeof options.fetch !== "function") {
    throw new TypeError("createHttpTransport requires a fetch implementation");
  }
  if (typeof options.token !== "string" || options.token.length === 0) {
    throw new TypeError("token must be a non-empty string");
  }
  const url = endpointUrl(options.endpoint);
  const timeoutMs = options.timeoutMs ?? 10_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
    throw new TypeError("timeoutMs must be a positive integer");
  }

  return {
    async send(request: RpcRequestEnvelope): Promise<unknown> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await options.fetch(url, {
          method: "POST",
          headers: {
            authorization: `Bearer ${options.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(request),
          signal: controller.signal,
        });
        return await response.json();
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
