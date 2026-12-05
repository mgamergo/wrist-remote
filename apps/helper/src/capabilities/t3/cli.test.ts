import { describe, expect, test } from "bun:test";
import type { CommandResult } from "../../platform/process";
import threadList from "./__fixtures__/t3-thread-list.json";
import threadShow from "./__fixtures__/t3-thread-show.json";
import { createT3CliCapability } from "./cli";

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

type Call = { argv: readonly string[]; input?: string | undefined };

function fakeRunner(script: (argv: readonly string[]) => CommandResult) {
  const calls: Call[] = [];
  const runner = async (argv: readonly string[], options?: { input?: string | undefined }) => {
    calls.push({ argv, input: options?.input });
    return script(argv);
  };
  return { calls, runner };
}

function listOutput(value: unknown = threadList): string {
  return JSON.stringify(value);
}

function t3(script: (argv: readonly string[]) => CommandResult, allowlist?: string[]) {
  const fake = fakeRunner(script);
  const capability = createT3CliCapability({
    runner: fake.runner,
    t3Bin: "/fake/t3",
    project: "/project",
    ...(allowlist !== undefined ? { allowlist } : {}),
  });
  return { ...fake, capability };
}

function defaultScript(argv: readonly string[]): CommandResult {
  if (argv.includes("list")) return commandResult({ stdout: listOutput() });
  if (argv.includes("show")) return commandResult({ stdout: JSON.stringify(threadShow) });
  if (argv.includes("send")) {
    return commandResult({
      stdout: JSON.stringify({
        threadId: "thread-example-1",
        messageId: "message-1",
        delivery: "queued",
      }),
    });
  }
  return commandResult({ exitCode: 1 });
}

describe("t3.listThreads", () => {
  test("runs the documented fixed argv, normalizes, sorts newest first, and caps at 20", async () => {
    const many = Array.from({ length: 25 }, (_, index) => ({
      threadId: `thread-${index}`,
      title: `title ${index}`,
      status: "idle",
      updatedAt: `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`,
    }));
    const { calls, capability } = t3(() => commandResult({ stdout: listOutput(many) }));
    const result = await capability.listThreads();

    expect(calls[0]?.argv).toEqual([
      "/fake/t3",
      "thread",
      "list",
      "--project",
      "/project",
      "--json",
    ]);
    expect(result.threads).toHaveLength(20);
    expect(result.threads[0]?.id).toBe("thread-24");
  });

  test("accepts the captured fixture shape and applies the allowlist", async () => {
    const { capability } = t3(defaultScript, ["thread-example-2"]);
    const result = await capability.listThreads();
    expect(result.threads).toEqual([
      {
        id: "thread-example-2",
        title: "A second example thread with a deliberately long title that…",
        status: "idle",
        updatedAt: "2026-01-01T11:05:00.000Z",
      },
    ]);
  });

  test("maps CLI failures and malformed JSON to t3_unavailable", async () => {
    for (const result of [
      commandResult({ exitCode: 1 }),
      commandResult({ stdout: "not json" }),
      commandResult({ timedOut: true }),
    ]) {
      const { capability } = t3(() => result);
      await expect(capability.listThreads()).rejects.toMatchObject({ code: "t3_unavailable" });
    }
  });
});

describe("t3.sendPrompt", () => {
  test("passes the prompt only on stdin and accepts a matching receipt", async () => {
    const { calls, capability } = t3(defaultScript);
    const result = await capability.sendPrompt({
      threadId: "thread-example-1",
      text: "dictated prompt",
    });

    expect(result).toEqual({
      threadId: "thread-example-1",
      delivered: true,
      messageId: "message-1",
    });
    const sendCall = calls.find((call) => call.argv.includes("send"));
    expect(sendCall?.argv).toEqual([
      "/fake/t3",
      "thread",
      "send",
      "thread-example-1",
      "-",
      "--json",
    ]);
    expect(sendCall?.input).toBe("dictated prompt");
    expect(sendCall?.argv.join(" ")).not.toContain("dictated prompt");
  });

  test("spawn ENOENT/EACCES is retryable t3_unavailable", async () => {
    const { capability } = t3((argv) =>
      argv.includes("send")
        ? commandResult({ spawned: false, spawnError: { code: "ENOENT", message: "missing" } })
        : defaultScript(argv)
    );
    await expect(
      capability.sendPrompt({ threadId: "thread-example-1", text: "hello" })
    ).rejects.toMatchObject({ code: "t3_unavailable" });
  });

  test("post-spawn failures and invalid receipts are delivery_unknown", async () => {
    const failureOutputs = [
      commandResult({ exitCode: 1 }),
      commandResult({ timedOut: true }),
      commandResult({ stdinError: { message: "broken pipe" } }),
      commandResult({ stdout: "not json" }),
      commandResult({
        stdout: JSON.stringify({ threadId: "other", messageId: "m", delivery: "queued" }),
      }),
      commandResult({ stdout: JSON.stringify({ queued: true }) }),
    ];
    for (const failure of failureOutputs) {
      const { capability } = t3((argv) => (argv.includes("send") ? failure : defaultScript(argv)));
      await expect(
        capability.sendPrompt({ threadId: "thread-example-1", text: "hello" })
      ).rejects.toMatchObject({ code: "delivery_unknown" });
    }
  });

  test("rejects threads outside the allowlist or list as not_found before sending", async () => {
    const { calls, capability } = t3(defaultScript, ["thread-example-2"]);
    await expect(
      capability.sendPrompt({ threadId: "thread-example-1", text: "hello" })
    ).rejects.toMatchObject({ code: "not_found" });
    expect(calls.some((call) => call.argv.includes("send"))).toBe(false);
  });
});

describe("t3.getReply", () => {
  test("uses the documented show argv and returns the latest assistant reply without timestamps", async () => {
    const { calls, capability } = t3(defaultScript);
    const result = await capability.getReply({ threadId: "thread-example-1" });

    const showCall = calls.find((call) => call.argv.includes("show"));
    expect(showCall?.argv).toEqual([
      "/fake/t3",
      "thread",
      "show",
      "thread-example-1",
      "--json",
      "--messages",
      "20",
    ]);
    expect(result).toEqual({
      threadId: "thread-example-1",
      state: "waiting",
      reply: { text: "Example assistant reply." },
    });
  });

  test("truncates replies to the contract length", async () => {
    const longReply = "x".repeat(1600);
    const show = {
      thread: { status: "idle" },
      messages: [{ role: "assistant", text: longReply }],
      error: "stale error is ignored",
    };
    const { capability } = t3((argv) =>
      argv.includes("show") ? commandResult({ stdout: JSON.stringify(show) }) : defaultScript(argv)
    );
    const result = await capability.getReply({ threadId: "thread-example-1" });
    expect(result.reply?.text).toHaveLength(1500);
  });
});
