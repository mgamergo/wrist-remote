import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHttpTransport, RpcClient } from "@zpr/client-core";
import { createT3CliCapability } from "../capabilities/t3/cli";
import type { CommandResult } from "../platform/process";
import type { HelperHandlers } from "../rpc/dispatcher";
import { MemoryIdempotencyStore } from "../rpc/idempotency";
import { type RunningHelperServer, startHelperServer } from "./server";

const token = "integration-token-with-at-least-32-chars";
const thread = {
  threadId: "thread-1",
  title: "Integration thread",
  status: "idle",
  updatedAt: "2026-01-01T12:00:00.000Z",
};

function commandResult(overrides: Partial<CommandResult> = {}): CommandResult {
  return {
    spawned: true,
    exitCode: 0,
    signal: null,
    killed: false,
    timedOut: false,
    stdout: "",
    stderr: "",
    spawnError: null,
    stdinError: null,
    ...overrides,
  };
}

describe("helper server integration", () => {
  let server: RunningHelperServer;
  let client: RpcClient;
  let sendMode: "success" | "post-spawn-failure" | "slow-success" = "success";
  let sendCount = 0;
  const sendInputs: string[] = [];

  beforeAll(() => {
    const runner = async (argv: readonly string[], options?: { input?: string | undefined }) => {
      if (argv.includes("list")) {
        return commandResult({ stdout: JSON.stringify([thread]) });
      }
      if (argv.includes("show")) {
        return commandResult({
          stdout: JSON.stringify({
            thread: { status: "waiting" },
            messages: [
              { role: "user", text: "prompt" },
              { role: "assistant", text: "latest reply" },
            ],
            error: null,
          }),
        });
      }
      if (argv.includes("send")) {
        sendCount += 1;
        sendInputs.push(options?.input ?? "");
        if (sendMode === "slow-success") {
          await new Promise((resolve) => setTimeout(resolve, 40));
        }
        if (sendMode === "post-spawn-failure") {
          return commandResult({ exitCode: 1, stderr: "post-spawn failure" });
        }
        return commandResult({
          stdout: JSON.stringify({
            threadId: "thread-1",
            messageId: "message-1",
            delivery: "queued",
          }),
        });
      }
      return commandResult({ exitCode: 1, stderr: "unexpected command" });
    };

    const t3 = createT3CliCapability({ runner, t3Bin: "/fake/t3", project: "/project" });
    const handlers: HelperHandlers = {
      "system.status": async () => ({
        hostname: "integration-host",
        uptimeSec: 10,
        loadAvg: [0, 0, 0],
        memory: { totalMB: 1024, availableMB: 512 },
        battery: null,
        time: "2026-01-01T00:00:00.000Z",
      }),
      "system.lockScreen": async () => ({ locked: true }),
      "t3.listThreads": async () => t3.listThreads(),
      "t3.sendPrompt": (args, context) => t3.sendPrompt(args, context),
      "t3.getReply": async (args) => t3.getReply(args),
    };

    server = startHelperServer({
      hostname: "127.0.0.1",
      port: 0,
      token,
      maxBodyBytes: 8192,
      handlers,
      idempotencyStore: new MemoryIdempotencyStore(),
      logger: { log: () => {} },
    });
    client = new RpcClient(
      createHttpTransport({
        endpoint: `http://127.0.0.1:${server.port}`,
        token,
        fetch,
        timeoutMs: 2000,
      })
    );
  });

  afterAll(async () => {
    await server.stop();
  });

  test("drives all five operations through client-core and http-transport", async () => {
    sendMode = "success";
    const status = await client.call("system.status", {});
    expect(status.ok).toBe(true);
    if (status.ok) expect(status.result.hostname).toBe("integration-host");

    const lock = await client.call("system.lockScreen", {});
    expect(lock.ok).toBe(true);

    const threads = await client.call("t3.listThreads", {});
    expect(threads.ok).toBe(true);
    if (threads.ok) expect(threads.result.threads[0]?.id).toBe("thread-1");

    const sent = await client.call(
      "t3.sendPrompt",
      { threadId: "thread-1", text: "integration prompt" },
      { requestId: "integration-all-ops" }
    );
    expect(sent.ok).toBe(true);
    if (sent.ok)
      expect(sent.result).toEqual({
        threadId: "thread-1",
        delivered: true,
        messageId: "message-1",
      });

    const reply = await client.call("t3.getReply", { threadId: "thread-1" });
    expect(reply.ok).toBe(true);
    if (reply.ok) expect(reply.result.reply?.text).toBe("latest reply");
  });

  test("a duplicate request id returns the stored outcome without resending", async () => {
    sendMode = "success";
    const before = sendCount;
    const args = { threadId: "thread-1", text: "send once" };
    const first = await client.call("t3.sendPrompt", args, { requestId: "duplicate-send" });
    const second = await client.call("t3.sendPrompt", args, { requestId: "duplicate-send" });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(sendCount - before).toBe(1);
    expect(sendInputs.filter((input) => input === "send once")).toHaveLength(1);
  });

  test("a concurrent duplicate joins the in-flight send", async () => {
    sendMode = "slow-success";
    const before = sendCount;
    const args = { threadId: "thread-1", text: "concurrent prompt" };
    const [first, second] = await Promise.all([
      client.call("t3.sendPrompt", args, { requestId: "inflight-send" }),
      client.call("t3.sendPrompt", args, { requestId: "inflight-send" }),
    ]);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(sendCount - before).toBe(1);
    sendMode = "success";
  });

  test("post-spawn failure is delivery_unknown and is cached without resending", async () => {
    sendMode = "post-spawn-failure";
    const before = sendCount;
    const args = { threadId: "thread-1", text: "failure prompt" };
    const first = await client.call("t3.sendPrompt", args, { requestId: "unknown-send" });
    const second = await client.call("t3.sendPrompt", args, { requestId: "unknown-send" });

    expect(first.ok).toBe(false);
    expect(second.ok).toBe(false);
    if (!first.ok) expect(first.error.code).toBe("delivery_unknown");
    if (!second.ok) expect(second.error.code).toBe("delivery_unknown");
    expect(sendCount - before).toBe(1);
    sendMode = "success";
  });

  test("wrong token is rejected with HTTP 401 and unauthorized", async () => {
    const response = await fetch(`http://127.0.0.1:${server.port}/v1/rpc`, {
      method: "POST",
      headers: { authorization: "Bearer wrong", "content-type": "application/json" },
      body: JSON.stringify({ v: 2, id: "wrong-token", op: "system.status", args: {} }),
    });

    expect(response.status).toBe(401);
    const body = (await response.json()) as { ok: boolean; error: { code: string } };
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("unauthorized");
  });
});
