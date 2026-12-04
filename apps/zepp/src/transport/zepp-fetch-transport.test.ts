import { describe, expect, test } from "bun:test";
import type { RpcRequestEnvelope } from "@zpr/contract/envelope";
import { createZeppFetchTransport, parseZeppFetchBody } from "./zepp-fetch-transport";

const request: RpcRequestEnvelope = { v: 2, id: "id-1", op: "system.status", args: {} };

describe("parseZeppFetchBody", () => {
  test("parses JSON strings and passes object bodies through", () => {
    expect(parseZeppFetchBody('{"ok":true}')).toEqual({ ok: true });
    const objectBody = { ok: false };
    expect(parseZeppFetchBody(objectBody)).toBe(objectBody);
    expect(parseZeppFetchBody("not json")).toBeUndefined();
  });
});

describe("createZeppFetchTransport", () => {
  test("posts the exact request as JSON with a bearer token", async () => {
    const calls: unknown[] = [];
    const transport = createZeppFetchTransport({
      endpoint: "https://host.tailnet.ts.net/",
      token: "secret-token",
      fetchImpl: async (req) => {
        calls.push(req);
        return { status: 200, body: { v: 2, id: "id-1", ok: true, result: {} } };
      },
    });

    await transport.send(request);
    expect(calls).toEqual([
      {
        url: "https://host.tailnet.ts.net/v1/rpc",
        method: "POST",
        headers: {
          authorization: "Bearer secret-token",
          "content-type": "application/json",
        },
        body: JSON.stringify(request),
      },
    ]);
  });

  test("accepts Zepp fetch implementations that return the parsed body directly", async () => {
    const transport = createZeppFetchTransport({
      endpoint: "https://host.tailnet.ts.net",
      token: "secret-token",
      fetchImpl: async () => ({ v: 2, id: "id-1", ok: true, result: {} }),
    });

    await expect(transport.send(request)).resolves.toMatchObject({ ok: true, id: "id-1" });
  });

  test("returns a protocol timeout envelope when the fetch does not finish", async () => {
    const transport = createZeppFetchTransport({
      endpoint: "https://host.tailnet.ts.net",
      token: "secret-token",
      timeoutMs: 1,
      fetchImpl: () => new Promise(() => {}),
    });

    await expect(transport.send(request)).resolves.toMatchObject({
      v: 2,
      id: "id-1",
      ok: false,
      error: { code: "timeout" },
    });
  });

  test("rejects invalid configuration at construction", () => {
    expect(() =>
      createZeppFetchTransport({
        endpoint: "http://host",
        token: "secret-token",
        fetchImpl: async () => ({}),
      })
    ).toThrow(TypeError);
    expect(() =>
      createZeppFetchTransport({
        endpoint: "https://host",
        token: "",
        fetchImpl: async () => ({}),
      })
    ).toThrow(TypeError);
  });
});
