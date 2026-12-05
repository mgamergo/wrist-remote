import { describe, expect, test } from "bun:test";
import type { HelperConfig } from "../config";
import type { CommandResult } from "../platform/process";
import { HelperError } from "../rpc/errors";
import { createCapabilities, createHelperHandlers } from ".";
import { disabledT3Capability } from "./t3";

const config: HelperConfig = {
  listenHost: "127.0.0.1",
  port: 8787,
  tokenFile: "/tmp/token",
  stateFile: "/tmp/state.sqlite",
  t3Bin: "t3",
  t3Project: "/project",
  maxBodyBytes: 8192,
  configPath: "/tmp/config.json",
};

const calls: string[][] = [];
async function runner(argv: readonly string[]): Promise<CommandResult> {
  calls.push([...argv]);
  return {
    spawned: true,
    exitCode: 1,
    signal: null,
    killed: false,
    timedOut: false,
    stdout: "",
    stderr: "",
    spawnError: null,
    stdinError: null,
  };
}

describe("createCapabilities", () => {
  test("wires every protocol operation to a capability", () => {
    const handlers = createHelperHandlers(
      createCapabilities(config, { runner, platform: "linux", uid: 1000 })
    );
    expect(Object.keys(handlers).sort()).toEqual([
      "system.lockScreen",
      "system.status",
      "t3.getReply",
      "t3.listThreads",
      "t3.sendPrompt",
    ]);
  });

  test("rejects host operating systems this release does not support", () => {
    for (const platform of ["darwin", "win32"] as const) {
      expect(() => createCapabilities(config, { runner, platform })).toThrow("Linux only");
    }
  });

  test("disables T3 without a project and never runs the T3 CLI", async () => {
    calls.length = 0;
    const { t3 } = createCapabilities(
      { ...config, t3Project: undefined },
      { runner, platform: "linux", uid: 1000 }
    );
    expect(t3).toBe(disabledT3Capability);

    const send = t3.sendPrompt({ threadId: "thread", text: "hi" });
    expect(send.submissionMayHaveHappened()).toBe(false);
    const error = await send.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HelperError);
    expect((error as HelperError).code).toBe("t3_unavailable");
    await expect(t3.listThreads()).rejects.toThrow("not configured");
    expect(calls).toHaveLength(0);
  });
});
