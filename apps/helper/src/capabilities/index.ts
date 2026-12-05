import type { HelperConfig } from "../config";
import type { CommandRunner } from "../platform/process";
import type { HelperHandlers } from "../rpc/dispatcher";
import { createSystemCapability, type SystemCapability } from "./system";
import { createT3Capability, type T3Capability } from "./t3";

export type HelperCapabilities = {
  system: SystemCapability;
  t3: T3Capability;
};

export type CapabilityEnvironment = {
  runner: CommandRunner;
  platform?: NodeJS.Platform;
  uid?: number;
};

/** Builds every capability from config. Throws on an unsupported host OS. */
export function createCapabilities(
  config: HelperConfig,
  { runner, platform, uid }: CapabilityEnvironment
): HelperCapabilities {
  return {
    system: createSystemCapability({
      runner,
      lockSessionId: config.lockSessionId,
      ...(platform !== undefined ? { platform } : {}),
      ...(uid !== undefined ? { uid } : {}),
    }),
    t3: createT3Capability(
      config.t3Project === undefined
        ? undefined
        : {
            bin: config.t3Bin,
            project: config.t3Project,
            threadAllowlist: config.t3ThreadAllowlist,
          },
      runner
    ),
  };
}

/** Maps every protocol operation to a capability. A new operation fails to compile until it is wired here. */
export function createHelperHandlers({ system, t3 }: HelperCapabilities): HelperHandlers {
  return {
    "system.status": () => system.status(),
    "system.lockScreen": () => system.lockScreen(),
    "t3.listThreads": () => t3.listThreads(),
    "t3.sendPrompt": (args, context) => t3.sendPrompt(args, context),
    "t3.getReply": (args) => t3.getReply(args),
  };
}
