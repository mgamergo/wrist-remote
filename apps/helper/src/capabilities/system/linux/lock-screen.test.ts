import { describe, expect, test } from "bun:test";
import type { CommandResult } from "../../../platform/process";
import { createLockScreenCapability, resolveGraphicalSession } from "./lock-screen";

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

function sessionProperties(
  type: string,
  className = "user",
  seat = "seat0",
  remote = "no",
  user = 1000
): string {
  return `User=${user}\nType=${type}\nClass=${className}\nSeat=${seat}\nRemote=${remote}\n`;
}

function fakeLoginctl(stdoutForShow: Record<string, string>) {
  const calls: readonly string[][] = [];
  const mutableCalls: string[][] = [];
  const runner = async (argv: readonly string[]) => {
    mutableCalls.push([...argv]);
    if (argv[1] === "list-sessions") {
      return commandResult({ stdout: "1 1000 user seat0\n2 1000 user seat0\n3 1001 user seat0\n" });
    }
    if (argv[1] === "show-session") {
      return commandResult({ stdout: stdoutForShow[argv[2] ?? ""] ?? "" });
    }
    return commandResult();
  };
  void calls;
  return { calls: mutableCalls, runner };
}

describe("resolveGraphicalSession", () => {
  test("selects the helper user's one seated graphical user session", async () => {
    const fake = fakeLoginctl({
      "1": sessionProperties("tty"),
      "2": sessionProperties("wayland"),
    });
    await expect(resolveGraphicalSession(fake.runner, 1000)).resolves.toBe("2");
    expect(fake.calls.some((argv) => argv[1] === "lock-session")).toBe(false);
  });

  test("rejects zero and multiple graphical sessions with actionable errors", async () => {
    const none = fakeLoginctl({ "1": sessionProperties("tty"), "2": sessionProperties("tty") });
    await expect(resolveGraphicalSession(none.runner, 1000)).rejects.toMatchObject({
      code: "action_failed",
      message: "no graphical session found for the helper user",
    });

    const multiple = fakeLoginctl({
      "1": sessionProperties("x11"),
      "2": sessionProperties("wayland"),
    });
    await expect(resolveGraphicalSession(multiple.runner, 1000)).rejects.toMatchObject({
      code: "action_failed",
      message: "multiple graphical sessions found; set lockSessionId",
    });
  });
});

describe("lockScreen", () => {
  test("locks only the resolved session with fixed argv and a separator", async () => {
    const fake = fakeLoginctl({ "2": sessionProperties("wayland") });
    const capability = createLockScreenCapability({ runner: fake.runner, uid: 1000 });
    await expect(capability.lockScreen()).resolves.toEqual({ locked: true });

    const lockCall = fake.calls.find((argv) => argv[1] === "lock-session");
    expect(lockCall).toEqual(["loginctl", "lock-session", "--", "2"]);
  });

  test("validates the configured override with show-session but does not probe sessions", async () => {
    const fake = fakeLoginctl({ session_9: sessionProperties("wayland") });
    const capability = createLockScreenCapability({
      runner: fake.runner,
      lockSessionId: "session_9",
      uid: 1000,
    });
    await capability.lockScreen();
    expect(fake.calls).toEqual([
      [
        "loginctl",
        "show-session",
        "session_9",
        "-p",
        "User",
        "-p",
        "Type",
        "-p",
        "Class",
        "-p",
        "Seat",
        "-p",
        "Remote",
      ],
      ["loginctl", "lock-session", "--", "session_9"],
    ]);
  });

  test("rejects a configured override owned by another user or not graphical before locking", async () => {
    for (const properties of [
      sessionProperties("wayland", "user", "seat0", "no", 1001),
      sessionProperties("tty"),
    ]) {
      const fake = fakeLoginctl({ session_9: properties });
      const capability = createLockScreenCapability({
        runner: fake.runner,
        lockSessionId: "session_9",
        uid: 1000,
      });
      await expect(capability.lockScreen()).rejects.toMatchObject({
        code: "action_failed",
        message: "configured lockSessionId is not a graphical session for the helper user",
      });
      expect(fake.calls.some((argv) => argv[1] === "lock-session")).toBe(false);
    }
  });

  test("rejects invalid overrides and command failure", async () => {
    const fake = fakeLoginctl({});
    expect(() =>
      createLockScreenCapability({ runner: fake.runner, lockSessionId: "-bad", uid: 1000 })
    ).toThrow("lockSessionId");

    const failing = async (argv: readonly string[]) =>
      commandResult({
        exitCode: argv[1] === "lock-session" ? 1 : 0,
        stdout: argv[1] === "show-session" ? sessionProperties("wayland") : "",
      });
    const capability = createLockScreenCapability({
      runner: failing,
      lockSessionId: "ok",
      uid: 1000,
    });
    await expect(capability.lockScreen()).rejects.toMatchObject({ code: "action_failed" });
  });
});
