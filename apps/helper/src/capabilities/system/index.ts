import type { SystemLockScreenResult, SystemStatusResult } from "@zpr/contract";
import type { CommandRunner } from "../../platform/process";
import type { DoctorCheck } from "../types";
import { createLinuxSystemCapability } from "./linux";

/**
 * Host-OS integration behind the `system.*` operations. Each supported OS has its
 * own directory (today only `linux/`) that implements this interface.
 */
export type SystemCapability = {
  status(): Promise<SystemStatusResult>;
  lockScreen(): Promise<SystemLockScreenResult>;
  doctor(): Promise<DoctorCheck[]>;
};

export type SystemCapabilityOptions = {
  runner: CommandRunner;
  platform?: NodeJS.Platform;
  lockSessionId?: string | undefined;
  uid?: number;
};

export const SUPPORTED_PLATFORMS: readonly NodeJS.Platform[] = ["linux"];

export class UnsupportedPlatformError extends Error {
  constructor(platform: string) {
    super(
      `zpr-helper supports Linux only in this release (detected ${platform}); ` +
        "macOS and Windows support is not available yet"
    );
    this.name = "UnsupportedPlatformError";
  }
}

export function createSystemCapability({
  runner,
  platform = process.platform,
  lockSessionId,
  uid = typeof process.getuid === "function" ? process.getuid() : -1,
}: SystemCapabilityOptions): SystemCapability {
  switch (platform) {
    case "linux":
      return createLinuxSystemCapability({ runner, lockSessionId, uid });
    default:
      throw new UnsupportedPlatformError(platform);
  }
}
