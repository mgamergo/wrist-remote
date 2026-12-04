import { describe, expect, test } from "bun:test";
import { systemStatusArgsSchema, systemStatusResultSchema } from "./operations/system-status";
import type { ArgsOf, OperationName, ResultOf } from "./registry";
import { OPERATION_NAMES, OPERATIONS } from "./registry";

describe("operation registry", () => {
  test("contains exactly the protocol v2 operations", () => {
    expect([...OPERATION_NAMES].sort().join(",")).toBe(
      ["system.status", "system.lockScreen", "t3.listThreads", "t3.sendPrompt", "t3.getReply"]
        .sort()
        .join(",")
    );
  });

  test("points each operation at its colocated schemas", () => {
    expect(OPERATIONS["system.status"].argsSchema).toBe(systemStatusArgsSchema);
    expect(OPERATIONS["system.status"].resultSchema).toBe(systemStatusResultSchema);
  });

  test("exposes operation-specific argument and result types", () => {
    const emptyStatusArgs: ArgsOf<"system.status"> = {};
    const sendArgs: ArgsOf<"t3.sendPrompt"> = { threadId: "thread", text: "hello" };
    const lockResult: ResultOf<"system.lockScreen"> = { locked: true };
    const op: OperationName = "t3.getReply";

    expect(emptyStatusArgs).toEqual({});
    expect(sendArgs.text).toBe("hello");
    expect(lockResult.locked).toBe(true);
    expect(op).toBe("t3.getReply");
  });
});
