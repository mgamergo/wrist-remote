import { describe, expect, test } from "bun:test";
import type { RpcRequestEnvelope } from "@zpr/contract/envelope";
import { createZmlTransport } from "./zml-transport";

describe("createZmlTransport", () => {
  test("wraps the request in ZML's RPC method envelope", async () => {
    const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const transport = createZmlTransport({
      async request<T>(data: { method: string; params: Record<string, unknown> }): Promise<T> {
        calls.push(data);
        return { echoed: true } as T;
      },
    });
    const request: RpcRequestEnvelope = { v: 2, id: "id-1", op: "system.status", args: {} };

    await expect(transport.send(request)).resolves.toEqual({ echoed: true });
    expect(calls).toEqual([
      { method: "RPC", params: request as unknown as Record<string, unknown> },
    ]);
  });

  test("rejects non-object requests before touching ZML", async () => {
    let called = false;
    const transport = createZmlTransport({
      async request<T>(): Promise<T> {
        called = true;
        return undefined as T;
      },
    });

    await expect(transport.send(null as unknown as RpcRequestEnvelope)).rejects.toThrow(TypeError);
    expect(called).toBe(false);
  });
});
