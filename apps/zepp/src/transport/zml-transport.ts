import type { Transport } from "@zpr/client-core/transport";

export interface ZmlRequester {
  request<T>(data: { method: string; params: Record<string, unknown> }): Promise<T>;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("RPC request must be an object");
  }
  return value as Record<string, unknown>;
}

export function createZmlTransport(owner: ZmlRequester): Transport {
  return {
    async send(request) {
      return owner.request({ method: "RPC", params: asRecord(request) });
    },
  };
}
