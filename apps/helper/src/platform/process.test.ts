import { describe, expect, test } from "bun:test";
import { runBunCommand } from "./process";

describe("runBunCommand", () => {
  test("runs fixed argv without a shell and passes input on stdin", async () => {
    const result = await runBunCommand(["/bin/cat"], { input: "hello stdin" });
    expect(result.spawned).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("hello stdin");
    expect(result.stderr).toBe("");
    expect(result.spawnError).toBeNull();
    expect(result.stdinError).toBeNull();
  });

  test("preserves nonzero exit metadata", async () => {
    const result = await runBunCommand(["/bin/false"]);
    expect(result.exitCode).toBe(1);
    expect(result.signal).toBeNull();
    expect(result.timedOut).toBe(false);
  });

  test("reports spawn failure without marking the process as spawned", async () => {
    const result = await runBunCommand(["/definitely/missing/zpr-test-command"]);
    expect(result.spawned).toBe(false);
    expect(result.spawnError?.code).toBe("ENOENT");
    expect(result.exitCode).toBeNull();
  });

  test("kills a timed-out process and preserves timeout metadata", async () => {
    const result = await runBunCommand(["/bin/sleep", "5"], { timeoutMs: 30 });
    expect(result.spawned).toBe(true);
    expect(result.timedOut).toBe(true);
    expect(result.killed).toBe(true);
    expect(result.signal === "SIGTERM" || result.signal === "SIGKILL").toBe(true);
  });

  test("validates argv and timeout inputs", async () => {
    await expect(runBunCommand([])).rejects.toThrow(TypeError);
    await expect(runBunCommand(["/bin/true"], { timeoutMs: 0 })).rejects.toThrow(TypeError);
  });
});
