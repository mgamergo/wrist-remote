import { describe, expect, test } from "bun:test";
import type { Transport } from "@zpr/client-core/transport";
import { buildWatchRequest, callWatchRpc } from "./watch-rpc";

function transportReturning(response: unknown): Transport {
  return { send: async () => response };
}

describe("buildWatchRequest", () => {
  test("builds protocol v2 envelopes and preserves a stable retry id", () => {
    const request = buildWatchRequest(
      "t3.sendPrompt",
      { threadId: "t1", text: "hello" },
      "stable-id"
    );

    expect(request).toEqual({
      v: 2,
      id: "stable-id",
      op: "t3.sendPrompt",
      args: { threadId: "t1", text: "hello" },
    });
  });

  test("rejects invalid runtime arguments", () => {
    expect(() => buildWatchRequest("t3.sendPrompt", { threadId: "", text: "hello" }, "id")).toThrow(
      TypeError
    );
    expect(() =>
      buildWatchRequest("t3.sendPrompt", { threadId: "t1", text: "x".repeat(2001) }, "id")
    ).toThrow(TypeError);
  });
});

describe("callWatchRpc", () => {
  test("accepts matching successful side-service results without zod", async () => {
    const result = await callWatchRpc(
      transportReturning({ ok: true, id: "id", op: "system.lockScreen", result: { locked: true } }),
      "system.lockScreen",
      {},
      "id"
    );

    expect(result).toEqual({
      ok: true,
      id: "id",
      op: "system.lockScreen",
      result: { locked: true },
    });
  });

  test("maps transport rejection, mismatched ids, and malformed errors displayably", async () => {
    const network = await callWatchRpc(
      { send: async () => Promise.reject(new Error("x")) },
      "system.status",
      {},
      "id"
    );
    expect(network).toMatchObject({
      ok: false,
      error: { code: "network", message: "No connection" },
    });

    const mismatch = await callWatchRpc(
      transportReturning({ ok: true, id: "other", op: "system.status", result: {} }),
      "system.status",
      {},
      "id"
    );
    expect(mismatch).toMatchObject({ ok: false, error: { code: "bad_response" } });

    const failure = await callWatchRpc(
      transportReturning({ ok: false, id: "id", op: "system.status", error: { code: "timeout" } }),
      "system.status",
      {},
      "id"
    );
    expect(failure).toMatchObject({ ok: false, error: { code: "timeout", message: "Timed out" } });
  });
});
