import { describe, expect, test } from "bun:test";
import type { SystemStatusResult } from "@zpr/contract/operations/system-status";
import type { ZeppFetchRequest } from "../transport/zepp-fetch-transport";
import { createSideRpcHandler } from "./rpc-service";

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
      settings: settings({ endpoint: "https://host.tailnet.ts.net", token: "secret-token" }),
      fetchImpl: async (request) => {
        calls.push(request);
        return {
          status: 200,
          body: JSON.stringify({ v: 2, id: "id-1", ok: true, result: statusResult() }),
        };
      },
    });

    const result = await handler({ v: 2, id: "id-1", op: "system.status", args: {} });

    expect(result).toMatchObject({ ok: true, id: "id-1", op: "system.status" });
    expect(calls[0]?.headers?.authorization).toBe("Bearer secret-token");
  });

  test("rejects unknown operations before fetching", async () => {
    let fetched = false;
    const handler = createSideRpcHandler({
      settings: settings({ endpoint: "https://host", token: "secret-token" }),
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
      settings: settings({ endpoint: "https://host", token: "secret-token" }),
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
      settings: settings({ endpoint: "https://host", token: "secret-token" }),
      fetchImpl: async () => ({ status: 200, body: { v: 2, id: "id-1", ok: true, result: {} } }),
    });

    const result = await handler({ v: 2, id: "id-1", op: "system.status", args: {} });

    expect(result).toMatchObject({ ok: false, id: "id-1", error: { code: "bad_response" } });
  });

  test("redacts the exact token if it appears in an error message", async () => {
    const handler = createSideRpcHandler({
      settings: settings({ endpoint: "https://host", token: "secret-token" }),
      fetchImpl: async () => ({
        status: 500,
        body: {
          v: 2,
          id: "id-1",
          ok: false,
          error: { code: "internal", message: "leak secret-token leak" },
        },
      }),
    });

    const result = await handler({ v: 2, id: "id-1", op: "system.status", args: {} });

    expect(JSON.stringify(result)).not.toContain("secret-token");
    expect(JSON.stringify(result)).toContain("[redacted]");
  });
});
