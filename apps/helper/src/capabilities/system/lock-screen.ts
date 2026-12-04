import { SESSION_ID_PATTERN } from "../../config";
import type { CommandResult, CommandRunner } from "../../platform/process";
import { helperError } from "../../rpc/dispatcher";

function commandFailed(result: CommandResult): boolean {
  return (
    result.spawnError !== null ||
    result.stdinError !== null ||
    result.timedOut ||
    result.signal !== null ||
    result.exitCode !== 0
  );
}

function parseSessionIds(stdout: string, uid: number): string[] {
  const ids: string[] = [];
  for (const line of stdout.split("\n")) {
    const fields = line.trim().split(/\s+/).filter(Boolean);
    if (fields.length < 2) continue;
    const [id, sessionUid] = fields;
    if (
      typeof id === "string" &&
      Number(sessionUid) === uid &&
      SESSION_ID_PATTERN.test(id) &&
      !ids.includes(id)
    ) {
      ids.push(id);
    }
  }
  return ids;
}

function parseSessionProperties(stdout: string): Record<string, string> {
  const properties: Record<string, string> = {};
  for (const line of stdout.split("\n")) {
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    properties[line.slice(0, separator)] = line.slice(separator + 1);
  }
  return properties;
}

function isGraphicalUserSessionProperties(
  properties: Record<string, string>,
  uid: number
): boolean {
  const seat = properties.Seat;
  return (
    properties.User === String(uid) &&
    properties.Class === "user" &&
    properties.Remote !== "yes" &&
    typeof seat === "string" &&
    seat.length > 0 &&
    seat !== "-" &&
    (properties.Type === "x11" || properties.Type === "wayland")
  );
}

export async function isGraphicalUserSession(
  runner: CommandRunner,
  sessionId: string,
  uid: number
): Promise<boolean> {
  const show = await runner(
    [
      "loginctl",
      "show-session",
      sessionId,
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
    { timeoutMs: 5000 }
  );
  if (commandFailed(show)) return false;
  return isGraphicalUserSessionProperties(parseSessionProperties(show.stdout), uid);
}

export async function resolveGraphicalSession(runner: CommandRunner, uid: number): Promise<string> {
  const list = await runner(["loginctl", "list-sessions", "--no-legend"], { timeoutMs: 5000 });
  if (commandFailed(list)) throw helperError("action_failed", "could not list login sessions");

  const graphical: string[] = [];
  for (const id of parseSessionIds(list.stdout, uid)) {
    if (await isGraphicalUserSession(runner, id, uid)) graphical.push(id);
  }

  if (graphical.length === 1) {
    const session = graphical[0];
    if (session) return session;
  }
  if (graphical.length === 0) {
    throw helperError("action_failed", "no graphical session found for the helper user");
  }
  throw helperError("action_failed", "multiple graphical sessions found; set lockSessionId");
}

export type LockScreenCapability = {
  lockScreen(): Promise<{ locked: true }>;
};

export function createLockScreenCapability({
  runner,
  lockSessionId,
  uid = typeof process.getuid === "function" ? process.getuid() : -1,
}: {
  runner: CommandRunner;
  lockSessionId?: string | undefined;
  uid?: number;
}): LockScreenCapability {
  if (lockSessionId !== undefined && !SESSION_ID_PATTERN.test(lockSessionId)) {
    throw new Error("lockSessionId must match /^[A-Za-z0-9_][A-Za-z0-9_-]*$/");
  }

  return {
    async lockScreen() {
      if (
        lockSessionId !== undefined &&
        !(await isGraphicalUserSession(runner, lockSessionId, uid))
      ) {
        throw helperError(
          "action_failed",
          "configured lockSessionId is not a graphical session for the helper user"
        );
      }
      const sessionId = lockSessionId ?? (await resolveGraphicalSession(runner, uid));
      const result = await runner(["loginctl", "lock-session", "--", sessionId], {
        timeoutMs: 5000,
      });
      if (commandFailed(result)) throw helperError("action_failed", "lock screen command failed");
      return { locked: true };
    },
  };
}
