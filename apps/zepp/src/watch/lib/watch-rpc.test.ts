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
      transportReturning({ v: 2, id: "id", ok: true, result: { locked: true } }),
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
      transportReturning({ v: 2, id: "other", ok: true, result: {} }),
      "system.status",
      {},
      "id"
    );
    expect(mismatch).toMatchObject({ ok: false, error: { code: "bad_response" } });

    const failure = await callWatchRpc(
      transportReturning({
        v: 2,
        id: "id",
        ok: false,
        error: { code: "timeout", message: "helper timed out" },
      }),
      "system.status",
      {},
      "id"
    );
    expect(failure).toMatchObject({
      ok: false,
      error: { code: "timeout", message: "helper timed out" },
    });
  });

  test("accepts a null-id error envelope but rejects a mismatched error id", async () => {
    const nullId = await callWatchRpc(
      transportReturning({
        v: 2,
        id: null,
        ok: false,
        error: { code: "unauthorized", message: "unauthorized" },
      }),
      "system.status",
      {},
      "id"
    );
    expect(nullId).toMatchObject({ ok: false, error: { code: "unauthorized" } });

    const mismatched = await callWatchRpc(
      transportReturning({
        v: 2,
        id: "other",
        ok: false,
        error: { code: "timeout", message: "timed out" },
      }),
      "system.status",
      {},
      "id"
    );
    expect(mismatched).toMatchObject({ ok: false, error: { code: "bad_response" } });
  });
});
