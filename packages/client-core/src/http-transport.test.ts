import { describe, expect, test } from "bun:test";
import type { RpcRequestEnvelope } from "@zpr/contract";
import { createHttpTransport, type FetchLike } from "./http-transport";

const request: RpcRequestEnvelope = {
  v: 2,
  id: "request-id",
  op: "system.status",
  args: {},
};

function recordingFetch(responseBody: unknown, delayMs = 0) {
  const calls: Array<{ input: string | URL; init?: RequestInit | undefined }> = [];
  const fetchImplementation: FetchLike = async (input, init) => {
    calls.push({ input, init });
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    return new Response(JSON.stringify(responseBody), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { calls, fetchImplementation };
}

describe("createHttpTransport", () => {
  test("posts the exact envelope to /v1/rpc with bearer auth and parses JSON", async () => {
    const { calls, fetchImplementation } = recordingFetch({ ok: true });
    const transport = createHttpTransport({
      endpoint: "http://127.0.0.1:8787/",
      token: "secret-token",
      fetch: fetchImplementation,
    });

    await expect(transport.send(request)).resolves.toEqual({ ok: true });
    const call = calls[0];
    if (!call) throw new Error("fetch was not called");
    expect(call.input).toBe("http://127.0.0.1:8787/v1/rpc");
    expect(call.init?.method).toBe("POST");
    expect(call.init?.body).toBe(JSON.stringify(request));
    const headers = call.init?.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer secret-token");
    expect(headers["content-type"]).toBe("application/json");
  });

  test("does not treat non-2xx responses as transport failures", async () => {
    const fetchImplementation: FetchLike = async () =>
      new Response(
        JSON.stringify({
          v: 2,
          id: "request-id",
          ok: false,
          error: { code: "unauthorized", message: "unauthorized" },
        }),
        {
          status: 401,
          headers: { "content-type": "application/json" },
        }
      );
    const transport = createHttpTransport({
      endpoint: new URL("http://127.0.0.1:8787"),
      token: "secret-token",
      fetch: fetchImplementation,
    });

    const response = (await transport.send(request)) as { ok: boolean };
    expect(response.ok).toBe(false);
  });

  test("aborts slow requests at the configured timeout", async () => {
    const fetchImplementation: FetchLike = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError"))
        );
      });
    const transport = createHttpTransport({
      endpoint: "http://127.0.0.1:8787",
      token: "secret-token",
      fetch: fetchImplementation,
      timeoutMs: 5,
    });

    await expect(transport.send(request)).rejects.toThrow();
  });

  test("validates construction inputs", () => {
    const fetchImplementation: FetchLike = async () => new Response("{}");
    expect(() =>
      createHttpTransport({ endpoint: "", token: "x", fetch: fetchImplementation })
    ).toThrow(TypeError);
    expect(() =>
      createHttpTransport({ endpoint: "http://x", token: "", fetch: fetchImplementation })
    ).toThrow(TypeError);
    expect(() =>
      createHttpTransport({
        endpoint: "http://x",
        token: "x",
        fetch: fetchImplementation,
        timeoutMs: 0,
      })
    ).toThrow(TypeError);
  });
});
