import { describe, expect, test } from "bun:test";
import type { RpcRequestEnvelope } from "@zpr/contract";
import { createRpcDispatcher, type RpcHandlers, type SendPromptExecution } from "./dispatcher";
import { HelperError } from "./errors";

function sendExecution(): SendPromptExecution {
  return Object.assign(
    Promise.resolve({ threadId: "thread", delivered: true as const, messageId: "message" }),
    { submissionMayHaveHappened: () => true }
  );
}

function handlers(): RpcHandlers {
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
    "t3.sendPrompt": () => sendExecution(),
    "t3.getReply": async (args) => ({ threadId: args.threadId, state: "idle", reply: null }),
  };
}

describe("createRpcDispatcher", () => {
  test("dispatches every operation with validated args and context", async () => {
    const dispatch = createRpcDispatcher(handlers());
    const request: RpcRequestEnvelope = {
      v: 2,
      id: "request-id",
      op: "t3.getReply",
      args: { threadId: "thread" },
    };
    await expect(dispatch(request)).resolves.toEqual({
      threadId: "thread",
      state: "idle",
      reply: null,
    });
  });

  test("returns invalid_args for strict schema violations", async () => {
    const dispatch = createRpcDispatcher(handlers());
    const request: RpcRequestEnvelope = {
      v: 2,
      id: "request-id",
      op: "t3.sendPrompt",
      args: { threadId: "thread", text: "hello", extra: true },
    };
    await expect(dispatch(request)).rejects.toMatchObject({ code: "invalid_args" });
  });

  test("returns unknown_op for a structurally valid future operation", async () => {
    const dispatch = createRpcDispatcher(handlers());
    const request: RpcRequestEnvelope = { v: 2, id: "request-id", op: "future.op", args: {} };
    await expect(dispatch(request)).rejects.toMatchObject({ code: "unknown_op" });
  });

  test("HelperError preserves protocol error codes", () => {
    expect(new HelperError("timeout", "timed out").code).toBe("timeout");
  });
});
