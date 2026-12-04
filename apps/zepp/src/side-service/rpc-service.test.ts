import { describe, expect, test } from "bun:test";
import { RpcClient } from "@zpr/client-core/rpc-client";
import type { SystemStatusResult } from "@zpr/contract/operations/system-status";
import type { ZeppFetchRequest } from "../transport/zepp-fetch-transport";
import { createZmlTransport, type ZmlRequester } from "../transport/zml-transport";
import { createSideRpcHandler } from "./rpc-service";

const TOKEN = "test-token-with-at-least-32-chars";

function statusResult(): SystemStatusResult {
  return {
    hostname: "host",
    uptimeSec: 1,
    loadAvg: [0, 0, 0],
    memory: { totalMB: 1, availableMB: 1 },
    battery: null,
    time: "now",
  };
}

function settings(values: Record<string, string>) {
  return { getItem: (key: string) => values[key] };
}

describe("createSideRpcHandler", () => {
  test("forwards a contract operation with settings-injected auth and returns a validated result", async () => {
    const calls: ZeppFetchRequest[] = [];
    const handler = createSideRpcHandler({
      settings: settings({ endpoint: "https://host.tailnet.ts.net", token: TOKEN }),
      fetchImpl: async (request) => {
        calls.push(request);
        return {
          status: 200,
          body: JSON.stringify({ v: 2, id: "id-1", ok: true, result: statusResult() }),
        };
      },
    });

    const result = await handler({ v: 2, id: "id-1", op: "system.status", args: {} });

    expect(result).toMatchObject({ v: 2, ok: true, id: "id-1" });
    expect(calls[0]?.headers?.authorization).toBe(`Bearer ${TOKEN}`);
  });

  test("wires the ZML transport and side service into client-core for a successful call", async () => {
    const handler = createSideRpcHandler({
      settings: settings({ endpoint: "https://host.tailnet.ts.net", token: TOKEN }),
      fetchImpl: async (request) => {
        const body = JSON.parse(String(request.body)) as { id: string };
        return {
          status: 200,
          body: JSON.stringify({ v: 2, id: body.id, ok: true, result: statusResult() }),
        };
      },
    });
    const requester: ZmlRequester = {
      async request<T>(data: { method: string; params: Record<string, unknown> }): Promise<T> {
        return (await handler(data.params)) as T;
      },
    };
    const client = new RpcClient(createZmlTransport(requester));

    const result = await client.call("system.status", {}, { requestId: "zml-id" });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.result.hostname).toBe("host");
  });

  test("preserves relay network and not_configured failures through ZML to client-core", async () => {
    async function callWithHandler(handler: ReturnType<typeof createSideRpcHandler>) {
      const requester: ZmlRequester = {
        async request<T>(data: { method: string; params: Record<string, unknown> }): Promise<T> {
          return (await handler(data.params)) as T;
        },
      };
      return new RpcClient(createZmlTransport(requester)).call(
        "system.status",
        {},
        { requestId: "zml-id" }
      );
    }

    const networkHandler = createSideRpcHandler({
      settings: settings({ endpoint: "https://host.tailnet.ts.net", token: TOKEN }),
      fetchImpl: async () => {
        throw new Error("offline");
      },
    });
    const networkResult = await callWithHandler(networkHandler);
    expect(networkResult.ok).toBe(false);
    if (!networkResult.ok) expect(networkResult.error.code).toBe("network");

    const unconfiguredHandler = createSideRpcHandler({
      settings: settings({ endpoint: "", token: "" }),
      fetchImpl: async () => ({}),
    });
    const unconfiguredResult = await callWithHandler(unconfiguredHandler);
    expect(unconfiguredResult.ok).toBe(false);
    if (!unconfiguredResult.ok) expect(unconfiguredResult.error.code).toBe("not_configured");
  });

  test("rejects unknown operations before fetching", async () => {
    let fetched = false;
    const handler = createSideRpcHandler({
      settings: settings({ endpoint: "https://host", token: TOKEN }),
      fetchImpl: async () => {
        fetched = true;
        return {};
      },
    });

    const result = await handler({ v: 2, id: "id-1", op: "shell.exec", args: {} });

    expect(result).toMatchObject({ ok: false, error: { code: "bad_response" } });
    expect(fetched).toBe(false);
  });

  test("rejects strict operation argument violations before fetching", async () => {
    let fetched = false;
    const handler = createSideRpcHandler({
      settings: settings({ endpoint: "https://host", token: TOKEN }),
      fetchImpl: async () => {
        fetched = true;
        return {};
      },
    });

    const result = await handler({
      v: 2,
      id: "id-1",
      op: "t3.sendPrompt",
      args: { threadId: "t1", text: "" },
    });

    expect(result).toMatchObject({ ok: false, error: { code: "invalid_args" } });
    expect(fetched).toBe(false);
  });

  test("returns not_configured for missing or insecure settings without fetching", async () => {
    let fetched = false;
    const handler = createSideRpcHandler({
      settings: settings({ endpoint: "http://host", token: "" }),
      fetchImpl: async () => {
        fetched = true;
        return {};
      },
    });

    const result = await handler({ v: 2, id: "id-1", op: "system.status", args: {} });

    expect(result).toMatchObject({ ok: false, error: { code: "not_configured" } });
    expect(fetched).toBe(false);
  });

  test("does not forward malformed helper results to the watch", async () => {
    const handler = createSideRpcHandler({
      settings: settings({ endpoint: "https://host", token: TOKEN }),
      fetchImpl: async () => ({ status: 200, body: { v: 2, id: "id-1", ok: true, result: {} } }),
    });

    const result = await handler({ v: 2, id: "id-1", op: "system.status", args: {} });

    expect(result).toMatchObject({ ok: false, id: "id-1", error: { code: "bad_response" } });
  });

  test("redacts only error message text and never protocol fields", async () => {
    const handler = createSideRpcHandler({
      settings: settings({ endpoint: "https://host", token: TOKEN }),
      fetchImpl: async () => ({
        status: 500,
        body: {
          v: 2,
          id: TOKEN,
          ok: false,
          error: { code: "internal", message: `leak ${TOKEN} leak` },
        },
      }),
    });

    const result = await handler({ v: 2, id: TOKEN, op: "system.status", args: {} });

    expect(result).toEqual({
      v: 2,
      id: TOKEN,
      ok: false,
      error: { code: "internal", message: "leak [redacted] leak" },
    });
  });

  test("rejects tokens shorter than 32 characters as not_configured without fetching", async () => {
    let fetched = false;
    const handler = createSideRpcHandler({
      settings: settings({ endpoint: "https://host", token: "a" }),
      fetchImpl: async () => {
        fetched = true;
        return {};
      },
    });

    const result = await handler({ v: 2, id: "id-1", op: "system.status", args: {} });

    expect(result).toMatchObject({
      v: 2,
      id: "id-1",
      ok: false,
      error: { code: "not_configured" },
    });
    expect(fetched).toBe(false);
  });
});
