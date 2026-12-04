import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FetchLike } from "@zpr/client-core";
import type { RpcRequestEnvelope } from "@zpr/contract";
import { parseCliArgs, runCli, usage } from "./cli";

const token = "cli-token-with-at-least-32-chars";

function tempToken(): { path: string; env: Record<string, string> } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zpr-cli-test-"));
  const tokenPath = path.join(dir, "token");
  fs.writeFileSync(tokenPath, `${token}\n`, { mode: 0o600 });
  return { path: tokenPath, env: {} };
}

function captureIO() {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      stdout: (line: string) => stdout.push(line),
      stderr: (line: string) => stderr.push(line),
    },
  };
}

function envelopeResponse(request: RpcRequestEnvelope, result: unknown): Response {
  return new Response(JSON.stringify({ v: 2, id: request.id, ok: true, result }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function requestFrom(init?: RequestInit): RpcRequestEnvelope {
  if (typeof init?.body !== "string") throw new Error("missing JSON request body");
  return JSON.parse(init.body) as RpcRequestEnvelope;
}

describe("parseCliArgs", () => {
  test("parses commands and global flags", () => {
    expect(parseCliArgs(["status", "--url", "http://example", "--json"], {})).toEqual({
      command: { name: "status" },
      url: "http://example",
      tokenFile: path.join(os.homedir(), ".config", "zepp-pc-remote", "token"),
      json: true,
    });
    expect(parseCliArgs(["send", "thread", "hello", "world"], {}).command).toEqual({
      name: "send",
      threadId: "thread",
      text: "hello world",
    });
    expect(parseCliArgs(["reply", "thread"], {}).command).toEqual({
      name: "reply",
      threadId: "thread",
    });
    expect(() => parseCliArgs(["send", "thread"], {})).toThrow("invalid command");
    expect(() => parseCliArgs(["status", "--bogus"], {})).toThrow("unknown argument");
  });

  test("help usage documents every command", () => {
    const text = usage();
    for (const command of ["status", "lock", "threads", "send", "reply"]) {
      expect(text).toContain(`zpr ${command}`);
    }
  });
});

describe("runCli", () => {
  test("prints readable status output", async () => {
    const tokenFile = tempToken();
    const output = captureIO();
    const fetchImplementation: FetchLike = async (_input, init) =>
      envelopeResponse(requestFrom(init), {
        hostname: "workstation",
        uptimeSec: 3660,
        loadAvg: [0.1, 0.2, 0.3],
        memory: { totalMB: 2048, availableMB: 1024 },
        battery: { percent: 90, charging: true },
        time: "2026-01-01T00:00:00.000Z",
      });

    const code = await runCli(["status", "--token-file", tokenFile.path], {
      env: tokenFile.env,
      fetch: fetchImplementation,
      io: output.io,
    });

    expect(code).toBe(0);
    expect(output.stdout[0]).toContain("host: workstation");
    expect(output.stdout[0]).toContain("uptime: 1h 1m");
    expect(output.stdout[0]).toContain("battery: 90% (charging)");
    expect(output.stderr).toHaveLength(0);
  });

  test("prints machine-readable JSON when --json is set", async () => {
    const tokenFile = tempToken();
    const output = captureIO();
    const fetchImplementation: FetchLike = async (_input, init) =>
      envelopeResponse(requestFrom(init), {
        threads: [{ id: "thread", title: "Title", status: "idle", updatedAt: null }],
      });

    const code = await runCli(["threads", "--json", "--token-file", tokenFile.path], {
      env: tokenFile.env,
      fetch: fetchImplementation,
      io: output.io,
    });

    expect(code).toBe(0);
    const line = output.stdout[0];
    if (!line) throw new Error("missing stdout");
    const parsed = JSON.parse(line) as { ok: boolean; result: { threads: unknown[] } };
    expect(parsed.ok).toBe(true);
    expect(parsed.result.threads).toHaveLength(1);
  });

  test("send retries network failure once with the same request id", async () => {
    const tokenFile = tempToken();
    const output = captureIO();
    const requestIds: string[] = [];
    let attempts = 0;
    const fetchImplementation: FetchLike = async (_input, init) => {
      attempts += 1;
      const request = requestFrom(init);
      requestIds.push(request.id);
      if (attempts === 1) throw new Error("socket closed");
      return envelopeResponse(request, {
        threadId: "thread",
        delivered: true,
        messageId: "message",
      });
    };

    const code = await runCli(["send", "thread", "hello", "--token-file", tokenFile.path], {
      env: tokenFile.env,
      fetch: fetchImplementation,
      io: output.io,
      retryDelayMs: 0,
    });

    expect(code).toBe(0);
    expect(attempts).toBe(2);
    expect(requestIds).toHaveLength(2);
    expect(requestIds[0]).toBe(requestIds[1]);
    expect(output.stdout[0]).toBe("Delivered to thread (message message)");
  });

  test("invalid send input is formatted as an error without touching the transport", async () => {
    const tokenFile = tempToken();
    const output = captureIO();
    let requests = 0;
    const fetchImplementation: FetchLike = async () => {
      requests += 1;
      throw new Error("transport should not be used");
    };

    const code = await runCli(["send", "thread", "", "--json", "--token-file", tokenFile.path], {
      env: tokenFile.env,
      fetch: fetchImplementation,
      io: output.io,
    });

    expect(code).toBe(1);
    expect(requests).toBe(0);
    const line = output.stdout[0];
    if (!line) throw new Error("missing stdout");
    const parsed = JSON.parse(line) as { ok: boolean; error: { code: string; message: string } };
    expect(parsed.ok).toBe(false);
    expect(parsed.error.code).toBe("invalid_args");
    expect(parsed.error.message).toContain("prompt text must be 1-2000 characters");
    expect(output.stderr.join("\n")).not.toContain("TypeError");
  });

  test("an ambiguous bad_response retries with the stable id and can confirm delivery", async () => {
    const tokenFile = tempToken();
    const output = captureIO();
    const requestIds: string[] = [];
    let attempts = 0;
    const fetchImplementation: FetchLike = async (_input, init) => {
      attempts += 1;
      const request = requestFrom(init);
      requestIds.push(request.id);
      if (attempts === 1) return envelopeResponse(request, { threadId: "thread" });
      return envelopeResponse(request, {
        threadId: "thread",
        delivered: true,
        messageId: "confirmed-message",
      });
    };

    const code = await runCli(["send", "thread", "hello", "--token-file", tokenFile.path], {
      env: tokenFile.env,
      fetch: fetchImplementation,
      io: output.io,
      retryDelayMs: 0,
    });

    expect(code).toBe(0);
    expect(attempts).toBe(2);
    expect(requestIds[0]).toBe(requestIds[1]);
    expect(output.stdout[0]).toBe("Delivered to thread (message confirmed-message)");
  });

  test("repeated bad_response surfaces delivery_unknown guidance", async () => {
    const tokenFile = tempToken();
    const output = captureIO();
    let attempts = 0;
    const fetchImplementation: FetchLike = async (_input, init) => {
      attempts += 1;
      return envelopeResponse(requestFrom(init), { threadId: "thread" });
    };

    const code = await runCli(["send", "thread", "hello", "--token-file", tokenFile.path], {
      env: tokenFile.env,
      fetch: fetchImplementation,
      io: output.io,
      retryDelayMs: 0,
    });

    expect(code).toBe(1);
    expect(attempts).toBe(2);
    expect(output.stderr[0]).toBe("Error: Delivery unknown — check the thread before resending");
  });

  test("two lost send responses surface delivery_unknown guidance", async () => {
    const tokenFile = tempToken();
    const output = captureIO();
    let attempts = 0;
    const fetchImplementation: FetchLike = async () => {
      attempts += 1;
      throw new Error("socket closed before response");
    };

    const code = await runCli(["send", "thread", "hello", "--token-file", tokenFile.path], {
      env: tokenFile.env,
      fetch: fetchImplementation,
      io: output.io,
      retryDelayMs: 0,
    });

    expect(code).toBe(1);
    expect(attempts).toBe(2);
    expect(output.stderr[0]).toBe("Error: Delivery unknown — check the thread before resending");
  });

  test("reply prints state and latest reply in readable mode", async () => {
    const tokenFile = tempToken();
    const output = captureIO();
    const fetchImplementation: FetchLike = async (_input, init) =>
      envelopeResponse(requestFrom(init), {
        threadId: "thread",
        state: "waiting",
        reply: { text: "assistant answer" },
      });

    const code = await runCli(["reply", "thread", "--token-file", tokenFile.path], {
      env: tokenFile.env,
      fetch: fetchImplementation,
      io: output.io,
    });

    expect(code).toBe(0);
    expect(output.stdout[0]).toBe("State: waiting\nassistant answer");
  });

  test("protocol errors are readable and nonzero", async () => {
    const tokenFile = tempToken();
    const output = captureIO();
    const fetchImplementation: FetchLike = async (_input, init) => {
      const request = requestFrom(init);
      return new Response(
        JSON.stringify({
          v: 2,
          id: request.id,
          ok: false,
          error: { code: "unauthorized", message: "unauthorized" },
        }),
        { status: 401, headers: { "content-type": "application/json" } }
      );
    };

    const code = await runCli(["lock", "--token-file", tokenFile.path], {
      env: tokenFile.env,
      fetch: fetchImplementation,
      io: output.io,
    });

    expect(code).toBe(1);
    expect(output.stderr[0]).toBe("Error: unauthorized");
  });

  test("ZPR_TOKEN overrides token files and missing tokens are nonzero", async () => {
    const output = captureIO();
    const fetchImplementation: FetchLike = async (_input, init) =>
      envelopeResponse(requestFrom(init), { locked: true });

    const okCode = await runCli(["lock"], {
      env: { ZPR_TOKEN: token },
      fetch: fetchImplementation,
      io: output.io,
    });
    expect(okCode).toBe(0);

    const missingOutput = captureIO();
    const missingCode = await runCli(["lock", "--token-file", "/definitely/missing/token"], {
      env: {},
      fetch: fetchImplementation,
      io: missingOutput.io,
    });
    expect(missingCode).toBe(1);
    expect(missingOutput.stderr[0]).toContain("Error:");
  });
});
