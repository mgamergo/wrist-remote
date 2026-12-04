import { describe, expect, test } from "bun:test";
import type {
  ErrorCode,
  OperationName,
  RequestId,
  RpcErrorEnvelope,
  RpcRequestEnvelope,
  RpcSuccessEnvelope,
  SystemStatusResult,
} from "@zpr/contract";
import { PROTOCOL_VERSION } from "@zpr/contract";
import { RpcClient } from "./rpc-client";
import type { Transport } from "./transport";

class FakeTransport implements Transport {
  readonly requests: RpcRequestEnvelope[] = [];

  constructor(private readonly respond: (request: RpcRequestEnvelope) => unknown) {}

  async send(request: RpcRequestEnvelope): Promise<unknown> {
    this.requests.push(request);
    return this.respond(request);
  }
}

function successEnvelope(id: RequestId, result: unknown): RpcSuccessEnvelope {
  return { v: PROTOCOL_VERSION, id, ok: true, result };
}

function errorEnvelope(id: RequestId | null, code: ErrorCode, message: string): RpcErrorEnvelope {
  return { v: PROTOCOL_VERSION, id, ok: false, error: { code, message } };
}

function statusResult(): SystemStatusResult {
  return {
    hostname: "workstation",
    uptimeSec: 42,
    loadAvg: [0, 0.5, 1],
    memory: { totalMB: 32000, availableMB: 16000 },
    battery: null,
    time: "2026-12-04T12:00:00.000Z",
  };
}

function firstRequest(transport: FakeTransport): RpcRequestEnvelope {
  const request = transport.requests[0];
  if (!request) throw new Error("fake transport did not receive a request");
  return request;
}

describe("RpcClient.call", () => {
  test("builds a protocol v2 envelope and returns a typed success result", async () => {
    const transport = new FakeTransport((request) => successEnvelope(request.id, statusResult()));
    const client = new RpcClient(transport);

    const result = await client.call("system.status", {});

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected success");
    expect(result.result.hostname).toBe("workstation");
    expect(result.result.memory.availableMB).toBe(16000);

    const request = firstRequest(transport);
    expect(request.v).toBe(2);
    expect(request.op).toBe("system.status");
    expect(request.args).toEqual({});
    expect(request.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(result.id).toBe(request.id);
  });

  test("reuses a caller-provided request id across transport retries", async () => {
    const transport = new FakeTransport((request) => successEnvelope(request.id, { locked: true }));
    const client = new RpcClient(transport);

    const first = await client.call("system.lockScreen", {}, { requestId: "stable-id_1" });
    const second = await client.call("system.lockScreen", {}, { requestId: "stable-id_1" });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(transport.requests.map((request) => request.id)).toEqual(["stable-id_1", "stable-id_1"]);
  });

  test("returns pre-envelope helper errors that use a null response id", async () => {
    const transport = new FakeTransport(() => errorEnvelope(null, "unauthorized", "unauthorized"));
    const client = new RpcClient(transport);

    const result = await client.call("system.status", {}, { requestId: "request-id" });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected failure");
    expect(result.error).toEqual({ code: "unauthorized", message: "unauthorized" });
    expect(result.id).toBe("request-id");
  });

  test("returns protocol errors instead of throwing and preserves their message", async () => {
    const transport = new FakeTransport((request) =>
      errorEnvelope(request.id, "timeout", "helper timed out")
    );
    const client = new RpcClient(transport);

    const result = await client.call("t3.listThreads", {});

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected failure");
    expect(result.error).toEqual({ code: "timeout", message: "helper timed out" });
  });

  test("returns network when the transport rejects", async () => {
    const transport = new FakeTransport(() => {
      throw new Error("socket closed");
    });
    const client = new RpcClient(transport);

    const result = await client.call("system.status", {});

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected failure");
    expect(result.error.code).toBe("network");
    expect(result.error.message).toBe("No connection");
  });

  test("returns bad_response for malformed envelopes, id mismatches, and invalid results", async () => {
    const malformedResponses: unknown[] = [
      null,
      { v: 1, id: "id", ok: true, result: {} },
      { v: 2, id: "other-id", ok: true, result: statusResult() },
      {
        v: 2,
        id: "request-id",
        ok: false,
        error: { code: "bad_response", message: "not protocol" },
      },
      successEnvelope("request-id", {}),
    ];

    for (const response of malformedResponses) {
      const transport = new FakeTransport(() => response);
      const client = new RpcClient(transport);
      const result = await client.call("system.status", {}, { requestId: "request-id" });

      expect(result.ok).toBe(false);
      if (result.ok) throw new Error("expected failure");
      expect(result.error.code).toBe("bad_response");
      expect(result.id).toBe("request-id");
    }
  });

  test("rejects a send receipt for a different thread as bad_response", async () => {
    const transport = new FakeTransport((request) =>
      successEnvelope(request.id, { threadId: "other-thread", delivered: true, messageId: "m1" })
    );
    const client = new RpcClient(transport);

    const result = await client.call("t3.sendPrompt", { threadId: "t1", text: "hello" });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected failure");
    expect(result.error.code).toBe("bad_response");
  });

  test("accepts a valid send receipt only when it matches the strict result schema", async () => {
    const transport = new FakeTransport((request) =>
      successEnvelope(request.id, { threadId: "t1", delivered: true, messageId: "m1" })
    );
    const client = new RpcClient(transport);

    const result = await client.call("t3.sendPrompt", { threadId: "t1", text: "hello" });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected success");
    expect(result.result.delivered).toBe(true);
    expect(result.result.messageId).toBe("m1");
  });

  test("throws TypeError only for programmer errors before touching the transport", async () => {
    const transport = new FakeTransport((request) => successEnvelope(request.id, {}));
    const client = new RpcClient(transport);

    await expect(client.call("t3.sendPrompt", { threadId: "t1", text: "" })).rejects.toThrow(
      TypeError
    );
    await expect(client.call("system.status", {}, { requestId: "bad id" })).rejects.toThrow(
      TypeError
    );
    await expect(client.call("not.real" as OperationName, {})).rejects.toThrow(TypeError);
    expect(transport.requests).toHaveLength(0);
  });

  test("rejects construction without a real transport", () => {
    expect(() => new RpcClient(null as unknown as Transport)).toThrow(TypeError);
  });
});
