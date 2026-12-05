import { describe, expect, test } from "bun:test";
import crypto from "node:crypto";
import type { T3SendPromptResult } from "@zpr/contract";
import { createT3CliCapability } from "../capabilities/t3/cli";
import type { CommandResult } from "../platform/process";
import type { HelperHandlers, SendPromptExecution } from "../rpc/dispatcher";
import { helperError } from "../rpc/errors";
import { MemoryIdempotencyStore, type StoredSendOutcome } from "../rpc/idempotency";
import { createHelperFetchHandler } from "./server";

const token = "test-token-with-at-least-32-chars";

function sendExecution(
  implementation: () => Promise<T3SendPromptResult>,
  submissionMayHaveHappened = () => true
): SendPromptExecution {
  return Object.assign(implementation(), { submissionMayHaveHappened });
}

function handlers(send?: HelperHandlers["t3.sendPrompt"]): HelperHandlers {
  return {
    "system.status": async () => ({
      hostname: "host",
      uptimeSec: 1,
      loadAvg: [0, 0, 0],
      memory: { totalMB: 1, availableMB: 1 },
      battery: null,
      time: "time",
    }),
    "system.lockScreen": async () => ({ locked: true }),
    "t3.listThreads": async () => ({ threads: [] }),
    "t3.sendPrompt":
      send ??
      (() =>
        sendExecution(async () => ({
          threadId: "thread",
          delivered: true,
          messageId: "message",
        }))),
    "t3.getReply": async (args) => ({ threadId: args.threadId, state: "idle", reply: null }),
  };
}

function rpcRequest(body: unknown): Request {
  return new Request("http://127.0.0.1/v1/rpc", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function makeHandler(options: {
  send?: HelperHandlers["t3.sendPrompt"];
  maxBodyBytes?: number;
  opTimeoutMs?: number;
  lines?: string[];
  store?: MemoryIdempotencyStore;
}) {
  return createHelperFetchHandler({
    token,
    maxBodyBytes: options.maxBodyBytes ?? 8192,
    handlers: handlers(options.send),
    idempotencyStore: options.store ?? new MemoryIdempotencyStore(),
    logger: { log: (entry) => options.lines?.push(JSON.stringify(entry)) },
    ...(options.opTimeoutMs !== undefined ? { opTimeoutMs: options.opTimeoutMs } : {}),
  });
}

describe("helper HTTP server", () => {
  test("health is unauthenticated and leaks only ok", async () => {
    const handler = makeHandler({});
    const response = await handler(new Request("http://127.0.0.1/v1/health"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  test("everything except POST /v1/rpc is 404", async () => {
    const handler = makeHandler({});
    const response = await handler(new Request("http://127.0.0.1/nope"));
    expect(response.status).toBe(404);
  });

  test("wrong or missing bearer token is unauthorized before reading the body", async () => {
    const handler = makeHandler({});
    const response = await handler(
      new Request("http://127.0.0.1/v1/rpc", {
        method: "POST",
        headers: { authorization: "Bearer wrong", "content-type": "application/json" },
        body: "{}",
      })
    );
    expect(response.status).toBe(401);
    const body = (await response.json()) as { id: unknown; ok: boolean; error: { code: string } };
    expect(body.id).toBeNull();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("unauthorized");
  });

  test("rejects malformed JSON, bad envelopes, unknown operations, and strict arg violations", async () => {
    const handler = makeHandler({});
    const malformed = await handler(
      new Request("http://127.0.0.1/v1/rpc", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: "not json",
      })
    );
    expect(malformed.status).toBe(400);

    const cases: Array<[unknown, string]> = [
      [{ v: 2, id: "id", op: "system.status", args: {}, extra: true }, "bad_request"],
      [{ v: 2, id: "id", op: "future.op", args: {} }, "unknown_op"],
      [
        { v: 2, id: "id", op: "t3.sendPrompt", args: { threadId: "thread", text: "hi", extra: 1 } },
        "invalid_args",
      ],
    ];
    for (const [body, code] of cases) {
      const response = await handler(rpcRequest(body));
      expect(response.status).toBe(400);
      const parsed = (await response.json()) as { error: { code: string } };
      expect(parsed.error.code).toBe(code);
    }
  });

  test("caps request bodies", async () => {
    const handler = makeHandler({ maxBodyBytes: 16 });
    const response = await handler(rpcRequest({ v: 2, id: "id", op: "system.status", args: {} }));
    expect(response.status).toBe(413);
    const parsed = (await response.json()) as { error: { code: string } };
    expect(parsed.error.code).toBe("too_large");
  });

  test("logs one redacted JSON entry per RPC without prompt or token material", async () => {
    const lines: string[] = [];
    const handler = makeHandler({ lines });
    const response = await handler(
      rpcRequest({
        v: 2,
        id: "send-id",
        op: "t3.sendPrompt",
        args: { threadId: "thread", text: "secret prompt" },
      })
    );
    expect(response.status).toBe(200);
    expect(lines).toHaveLength(1);
    const line = lines[0];
    if (!line) throw new Error("missing log line");
    expect(line).not.toContain("secret prompt");
    expect(line).not.toContain(token);
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.id).toBe("send-id");
    expect(parsed.op).toBe("t3.sendPrompt");
    expect(parsed.outcome).toBe("ok");
    expect(parsed.idempotency).toBe("miss");
  });

  test("outer timeout after submission stores delivery_unknown and repeats do not resend", async () => {
    let sendCount = 0;
    const send: HelperHandlers["t3.sendPrompt"] = () =>
      sendExecution(
        () =>
          new Promise<T3SendPromptResult>(() => {
            sendCount += 1;
          }),
        () => true
      );
    const handler = makeHandler({ send, opTimeoutMs: 5 });
    const body = {
      v: 2,
      id: "timeout-send",
      op: "t3.sendPrompt",
      args: { threadId: "thread", text: "hello" },
    };

    const first = await handler(rpcRequest(body));
    expect(first.status).toBe(502);
    expect(((await first.json()) as { error: { code: string } }).error.code).toBe(
      "delivery_unknown"
    );

    const second = await handler(rpcRequest(body));
    expect(second.status).toBe(502);
    expect(((await second.json()) as { error: { code: string } }).error.code).toBe(
      "delivery_unknown"
    );
    expect(sendCount).toBe(1);
  });

  test("outer timeout stores delivery_unknown even if the send later confirms", async () => {
    let finishSend: ((result: T3SendPromptResult) => void) | undefined;
    let sendCount = 0;
    const send: HelperHandlers["t3.sendPrompt"] = () =>
      sendExecution(
        () =>
          new Promise<T3SendPromptResult>((resolve) => {
            sendCount += 1;
            finishSend = resolve;
          }),
        () => true
      );
    const handler = makeHandler({ send, opTimeoutMs: 5 });
    const body = {
      v: 2,
      id: "late-confirm-send",
      op: "t3.sendPrompt",
      args: { threadId: "thread", text: "hello" },
    };

    const first = await handler(rpcRequest(body));
    expect(first.status).toBe(502);
    expect(((await first.json()) as { error: { code: string } }).error.code).toBe(
      "delivery_unknown"
    );

    finishSend?.({ threadId: "thread", delivered: true, messageId: "late-message" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const second = await handler(rpcRequest(body));
    expect(second.status).toBe(502);
    expect(((await second.json()) as { error: { code: string } }).error.code).toBe(
      "delivery_unknown"
    );
    expect(sendCount).toBe(1);
  });

  test("outer timeout during thread lookup cancels before spawning T3", async () => {
    let finishLookup: (() => void) | undefined;
    const lookup = new Promise<void>((resolve) => {
      finishLookup = resolve;
    });
    let sendCount = 0;
    const commandResult = (stdout: string): CommandResult => ({
      spawned: true,
      exitCode: 0,
      signal: null,
      killed: false,
      timedOut: false,
      stdout,
      stderr: "",
      spawnError: null,
      stdinError: null,
    });
    const runner = async (argv: readonly string[]) => {
      if (argv.includes("list")) {
        await lookup;
        return commandResult(
          JSON.stringify([{ threadId: "thread", title: "Thread", status: "idle" }])
        );
      }
      if (argv.includes("send")) {
        sendCount += 1;
        return commandResult(
          JSON.stringify({ threadId: "thread", messageId: "message", delivery: "queued" })
        );
      }
      return { ...commandResult(""), exitCode: 1 };
    };
    const t3 = createT3CliCapability({ runner, t3Bin: "/fake/t3", project: "/project" });
    const rpcHandlers: HelperHandlers = {
      ...handlers(),
      "t3.sendPrompt": (args, context) => t3.sendPrompt(args, context),
    };
    const handler = createHelperFetchHandler({
      token,
      maxBodyBytes: 8192,
      handlers: rpcHandlers,
      idempotencyStore: new MemoryIdempotencyStore(),
      logger: { log: () => {} },
      opTimeoutMs: 5,
    });

    const first = await handler(
      rpcRequest({
        v: 2,
        id: "lookup-timeout-send",
        op: "t3.sendPrompt",
        args: { threadId: "thread", text: "hello" },
      })
    );
    expect(first.status).toBe(504);
    expect(((await first.json()) as { error: { code: string } }).error.code).toBe("timeout");

    finishLookup?.();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sendCount).toBe(0);
  });

  test("unexpected send failure after possible submission is consistently delivery_unknown", async () => {
    let sendCount = 0;
    const send: HelperHandlers["t3.sendPrompt"] = () =>
      sendExecution(
        async () => {
          sendCount += 1;
          throw new Error("runner rejected unexpectedly");
        },
        () => true
      );
    const handler = makeHandler({ send });
    const body = {
      v: 2,
      id: "unexpected-rejection-send",
      op: "t3.sendPrompt",
      args: { threadId: "thread", text: "hello" },
    };

    for (const response of [await handler(rpcRequest(body)), await handler(rpcRequest(body))]) {
      expect(response.status).toBe(502);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        "delivery_unknown"
      );
    }
    expect(sendCount).toBe(1);
  });

  test("a failed delivery_unknown outcome write keeps the claim and still returns delivery_unknown", async () => {
    class FailingCompleteStore extends MemoryIdempotencyStore {
      override completeClaim(
        _id: string,
        _argsDigest: string,
        _outcome: StoredSendOutcome,
        _now = Date.now()
      ): void {
        throw new Error("sqlite write failed");
      }
    }

    let sendCount = 0;
    const send: HelperHandlers["t3.sendPrompt"] = () =>
      sendExecution(async () => {
        sendCount += 1;
        throw helperError(
          "delivery_unknown",
          "Delivery unknown — check the thread before resending"
        );
      });
    const store = new FailingCompleteStore();
    const handler = makeHandler({ send, store });
    const body = {
      v: 2,
      id: "unrecorded-unknown-send",
      op: "t3.sendPrompt",
      args: { threadId: "thread", text: "hello" },
    };

    for (const response of [await handler(rpcRequest(body)), await handler(rpcRequest(body))]) {
      expect(response.status).toBe(502);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        "delivery_unknown"
      );
    }
    expect(sendCount).toBe(1);
  });

  test("non-delivery send failures before acceptance are not cached as successful deliveries", async () => {
    let sendCount = 0;
    const send: HelperHandlers["t3.sendPrompt"] = () =>
      sendExecution(async () => {
        sendCount += 1;
        throw helperError("t3_unavailable", "T3 did not accept the message");
      });
    const handler = makeHandler({ send });
    const body = {
      v: 2,
      id: "retryable-send",
      op: "t3.sendPrompt",
      args: { threadId: "thread", text: "hello" },
    };

    for (const expectedStatus of [502, 502]) {
      const response = await handler(rpcRequest(body));
      expect(response.status).toBe(expectedStatus);
    }
    expect(sendCount).toBe(2);
  });
  test("invalid send arguments do not consume the request id", async () => {
    let sendCount = 0;
    const send: HelperHandlers["t3.sendPrompt"] = () =>
      sendExecution(async () => {
        sendCount += 1;
        return { threadId: "thread", delivered: true, messageId: "message" };
      });
    const handler = makeHandler({ send });
    const base = { v: 2, id: "validated-before-claim", op: "t3.sendPrompt" };

    const invalid = await handler(rpcRequest({ ...base, args: { threadId: "thread", text: "" } }));
    expect(invalid.status).toBe(400);
    expect(((await invalid.json()) as { error: { code: string } }).error.code).toBe("invalid_args");

    const valid = await handler(
      rpcRequest({ ...base, args: { threadId: "thread", text: "hello" } })
    );
    expect(valid.status).toBe(200);
    expect(sendCount).toBe(1);
  });

  test("request id reuse with different send arguments is rejected without resending", async () => {
    let sendCount = 0;
    const send: HelperHandlers["t3.sendPrompt"] = () =>
      sendExecution(async () => {
        sendCount += 1;
        return { threadId: "thread", delivered: true, messageId: "message" };
      });
    const handler = makeHandler({ send });
    const base = { v: 2, id: "stable-id", op: "t3.sendPrompt" };

    const first = await handler(
      rpcRequest({ ...base, args: { threadId: "thread", text: "original" } })
    );
    expect(first.status).toBe(200);

    const changed = await handler(
      rpcRequest({ ...base, args: { threadId: "thread", text: "changed" } })
    );
    expect(changed.status).toBe(400);
    expect(((await changed.json()) as { error: { code: string; message: string } }).error).toEqual({
      code: "invalid_args",
      message: "request id was already used with different arguments",
    });
    expect(sendCount).toBe(1);
  });

  test("an unresolved persisted claim is replayed as delivery_unknown without invoking T3", async () => {
    const store = new MemoryIdempotencyStore();
    const args = { threadId: "thread", text: "hello" };
    const digest = crypto.createHash("sha256").update(JSON.stringify(args), "utf8").digest("hex");
    expect(store.claim("crashed-send", digest)).toEqual({ status: "claimed" });

    let sendCount = 0;
    const send: HelperHandlers["t3.sendPrompt"] = () =>
      sendExecution(async () => {
        sendCount += 1;
        return { threadId: "thread", delivered: true, messageId: "message" };
      });
    const handler = makeHandler({ send, store });

    const response = await handler(
      rpcRequest({ v: 2, id: "crashed-send", op: "t3.sendPrompt", args })
    );
    expect(response.status).toBe(502);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("delivery_unknown");
    expect(body.error.message).toContain("check the thread before resending");
    expect(sendCount).toBe(0);
  });

  test("a persisted claim with different arguments is rejected without resending", async () => {
    const store = new MemoryIdempotencyStore();
    const original = { threadId: "thread", text: "original" };
    const digest = crypto
      .createHash("sha256")
      .update(JSON.stringify(original), "utf8")
      .digest("hex");
    expect(store.claim("crashed-send", digest)).toEqual({ status: "claimed" });

    let sendCount = 0;
    const send: HelperHandlers["t3.sendPrompt"] = () =>
      sendExecution(async () => {
        sendCount += 1;
        return { threadId: "thread", delivered: true, messageId: "message" };
      });
    const handler = makeHandler({ send, store });

    const response = await handler(
      rpcRequest({
        v: 2,
        id: "crashed-send",
        op: "t3.sendPrompt",
        args: { threadId: "thread", text: "changed" },
      })
    );
    expect(response.status).toBe(400);
    expect(sendCount).toBe(0);
  });
});
