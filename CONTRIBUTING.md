# Contributing to Wrist Remote

Thanks for helping. This guide covers the dev setup, the code rules, and how to add each kind of extension: a watch platform, a host OS, an agent integration, or a protocol operation.

For anything larger than a bug fix, please open an issue first so we can agree on the shape before you write code. Platform ports in particular touch the security model, and it's cheaper to discuss that up front.

## Setup

You need [Bun](https://bun.sh) 1.4 or newer. Building the Zepp app also needs Node.js and the Zeus CLI; nothing else does.

```sh
bun install
bun run check   # biome lint, strict typecheck of every workspace, all tests
```

`bun run check` must pass before you open a pull request. CI runs the same command.

## Code rules

- **Strict TypeScript.** No `any`, no non-null assertions to silence the compiler, no `@ts-ignore`. Parse untrusted data with the zod/mini schemas instead of casting it.
- **Tests sit next to the code** as `*.test.ts` and run with `bun test`. Anything that shells out takes a `CommandRunner`, so tests use a fake runner and never run `loginctl`, T3 or other real commands.
- **Dependencies point down**: `packages/contract` ← `packages/client-core` ← `apps/*`. Apps never import each other. Shared code moves down into a package. See [docs/architecture.md](docs/architecture.md).
- **Fail closed.** When an external tool's output doesn't match what we verified, return an error (`t3_unavailable`, `action_failed`, `delivery_unknown`) instead of guessing.
- **Never log secrets or content.** Tokens, prompts and replies must not reach logs; `platform/logger.ts` redacts them, so don't route around it.
- **Comments explain why**, not what.
- Formatting is Biome's. `bun run format` fixes it.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `feat(helper): …`, `fix(zepp): …`, `docs: …`.

## Where things live

```text
packages/contract       protocol: envelopes, error codes, one file per operation
packages/client-core    Transport interface, RpcClient, HTTP transport, display strings
apps/helper/src
  http/                 HTTP server, bearer auth, body limits
  rpc/                  dispatcher, errors, timeouts, idempotent t3.sendPrompt
  capabilities/
    index.ts            composition root: config → capabilities → operation handlers
    system/             SystemCapability + one directory per host OS (linux/)
    t3/                 T3Capability + the T3 CLI adapter (cli.ts)
  config.ts, doctor.ts, main.ts
apps/cli                reference client
apps/zepp               Zepp OS watch app, phone Side Service, settings page
docs/protocol.schema.json   generated JSON Schema for every envelope and operation
```

## Adding a watch platform

A watch client sends `POST /v1/rpc` requests to the helper with a bearer token and renders the results. The helper doesn't care what the client is.

**If the platform runs TypeScript or JavaScript**, reuse the packages:

1. Implement `Transport` (`send(request): Promise<unknown>`) for your path to the helper.
2. Call operations through `RpcClient` from `@zpr/client-core`. Use the shared types from `@zpr/contract`; don't fork operation names or envelope fields.
3. Put the app in `apps/<platform>`. `apps/cli` is the smallest complete example. If the runtime can't afford zod, copy the Zepp approach: manual envelope checks on the device, full validation on a phone or the helper (see "Why the watch bundles are zod-free" in the architecture doc).

**If it doesn't** (Swift on watchOS, Kotlin on Wear OS), implement the protocol directly:

1. Generate or hand-write models from [`docs/protocol.schema.json`](docs/protocol.schema.json). It covers the request, success and error envelopes and the args and result of every operation.
2. Map error codes to messages the way `packages/client-core/src/messages.ts` does, so every client says the same thing.
3. Put the project in `apps/<platform>` with its own README covering build, install and signing. These apps build with their own toolchains (Xcode, Gradle), so they're outside the Bun workspace and `bun run check`; say in the PR how you tested on a real device.

**Rules every client must follow:**

- **The token stays off the watch when there's a phone in the path.** Store it on the phone and relay, like the Zepp Side Service does. A watch that talks to the helper directly must keep it in the platform's secure storage.
- **Only `https://` endpoints.** The helper is reached through `tailscale serve`; never ask users to expose it any other way.
- **Retry a send with the same request id.** Generate one id per logical `t3.sendPrompt` and reuse it on retries, so the helper can deduplicate. On `delivery_unknown`, offer to read the reply; never resend automatically.

**Notes for specific platforms (not yet verified, please confirm in your PR):**

- _Apple Watch._ We don't know whether watchOS traffic reliably reaches a tailnet. The safest design mirrors Zepp: an iPhone companion app holds the endpoint and token, runs inside the tailnet through the Tailscale iOS app, and relays requests from the watch over WatchConnectivity.
- _Wear OS._ A standalone app can call the helper directly if the watch itself is on the tailnet. Otherwise relay through the phone with the Wearable Data Layer API.

## Adding a host OS

The PC side is the helper. Everything OS-specific sits behind `SystemCapability` in `apps/helper/src/capabilities/system/index.ts`:

```ts
type SystemCapability = {
  status(): Promise<SystemStatusResult>; // hostname, uptime, load, memory, battery, time
  lockScreen(): Promise<SystemLockScreenResult>;
  doctor(): Promise<DoctorCheck[]>; // read-only setup checks
};
```

To add macOS or Windows:

1. Create `capabilities/system/<os>/` (for example `darwin/` or `win32/`) with an `index.ts` that returns a `SystemCapability`. Use `linux/index.ts` as the template.
2. Add a `case` for the platform in `createSystemCapability` and add it to `SUPPORTED_PLATFORMS`.
3. Run every external command through the injected `CommandRunner` with a fixed argv array and no shell. Test it with a fake runner the way `linux/lock-screen.test.ts` does.
4. Make `doctor()` explain what's missing (permissions, a locked-down session) without changing anything.
5. Check the parts outside `system/` that assume POSIX:
   - `loadToken` in `config.ts` requires the token file to be mode `0600`. Windows needs an ACL-based check instead.
   - Default config and state paths follow XDG. Use the platform's usual locations.
   - `packaging/` only has a systemd unit. Add a launchd plist or a Windows service setup next to it.
   - `lockSessionId` in the config is a `loginctl` concept. Add OS-specific keys rather than reusing it.
6. Update the platform table in the README and say what you tested on.

`system.status` returns the same result on every OS. If a field isn't available, use its documented empty value (for example `battery: null`) rather than changing the contract.

## Adding or replacing an agent integration

The T3 Code integration is `T3Capability` in `apps/helper/src/capabilities/t3/index.ts`. Today the only implementation drives the T3 CLI (`cli.ts`); with no `t3Project` set, `disabledT3Capability` answers every `t3.*` call with `t3_unavailable`.

- **Reaching T3 another way** (a local API instead of the CLI, say): implement `T3Capability` in a new file in `t3/`, choose it in `createT3Capability`, and add any settings to `config.ts`. `sendPrompt` must report `submissionMayHaveHappened()` truthfully. Return `false` only when the prompt can't have reached T3, because the idempotency layer uses it to decide between allowing a retry and answering `delivery_unknown`.
- **A different agent tool**: don't squeeze it into `t3.*`. Open an issue to propose its operations under a new namespace, then follow "Adding a protocol operation" and add a capability module for it next to `t3/`.

## Adding a protocol operation

1. Add `packages/contract/src/operations/<namespace>-<name>.ts` with strict zod/mini args and result schemas, register it in `registry.ts`, and export it from `index.ts`.
2. Wire it in `apps/helper/src/capabilities/index.ts`. The helper won't compile until you do.
3. Run `bun run schema` to regenerate `docs/protocol.schema.json` (a test fails if you forget), and add the operation to the Protocol table in the README.
4. Add a display message for any new error code in `packages/client-core/src/messages.ts`.
5. Support it in the CLI. Other clients can follow later.

Keep the protocol version at `2` for additive changes. Removing or changing an existing field needs a version bump and a discussion first.

## Pull requests

A good PR says what changed, why, how you verified it (test output, plus screenshots or a recording for UI), and its known limitations. Keep each one focused; refactors and features are easier to review separately.

## Security

Please don't file public issues for vulnerabilities. See [SECURITY.md](SECURITY.md).
