import type { CommandRunner } from "../../../platform/process";
import type { DoctorCheck } from "../../types";
import type { SystemCapability } from "..";
import {
  createLockScreenCapability,
  isGraphicalUserSession,
  resolveGraphicalSession,
} from "./lock-screen";
import { getSystemStatus } from "./status";

async function graphicalSessionCheck(
  runner: CommandRunner,
  lockSessionId: string | undefined,
  uid: number
): Promise<DoctorCheck> {
  const name = "graphical session";
  try {
    if (lockSessionId === undefined) {
      return { name, ok: true, detail: `resolved ${await resolveGraphicalSession(runner, uid)}` };
    }
    const ok = await isGraphicalUserSession(runner, lockSessionId, uid);
    return {
      name,
      ok,
      detail: ok
        ? `configured override ${lockSessionId}`
        : `configured override ${lockSessionId} is not a graphical session for the helper user`,
    };
  } catch (error) {
    return { name, ok: false, detail: error instanceof Error ? error.message : String(error) };
  }
}

/** Linux: status from /proc and /sys, locking through systemd-logind (`loginctl`). */
export function createLinuxSystemCapability({
  runner,
  lockSessionId,
  uid,
}: {
  runner: CommandRunner;
  lockSessionId: string | undefined;
  uid: number;
}): SystemCapability {
  const lock = createLockScreenCapability({ runner, lockSessionId, uid });
  return {
    status: () => getSystemStatus(),
    lockScreen: () => lock.lockScreen(),
    doctor: async () => [await graphicalSessionCheck(runner, lockSessionId, uid)],
  };
}
