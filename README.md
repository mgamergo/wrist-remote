# Zepp PC Remote

Control an Ubuntu PC — status, screen lock, and T3 Code thread prompts/replies — from an Amazfit Zepp OS watch over BLE, the Zepp phone Side Service, and a private Tailscale tailnet.

> **Status: local verification only.** `bun run check` (160 tests) and `bun run build` pass on 2026-12-04, including round/square `.zab` builds. The app has **not** been run on a physical watch, phone, or Zepp simulator, and the locked-phone acceptance test has **not** been executed.

```mermaid
flowchart LR
  watch["Zepp OS watch app"]
  side["Zepp phone Side Service"]
  ts["tailscale serve\nHTTPS :443 → HTTP :8787"]
  helper["zpr-helper\n127.0.0.1:8787"]
  system["Ubuntu session\nloginctl · /proc · /sys"]
  t3["T3 CLI"]
  db[("SQLite idempotency store")]

  watch -->|"ZML over BLE"| side
  side -->|"HTTPS + bearer token"| ts
  ts -->|"loopback HTTP"| helper
  helper --> system
  helper --> t3
  helper --> db
```

## Features

- Voice-first watch UI with an animated orb that shows sending, delivery, thinking and reply states ([design](docs/design/watch-redesign.html)).
- PC status as activity-style rings: battery, memory and load, plus hostname and uptime.
- Hold-to-lock screen lock: a ring fills over 1.5 s and releasing early cancels.
- T3 thread list (newest first, capped at 20), prompt sending, and latest assistant reply. After delivery the watch follows the thread and buzzes when the reply arrives.
- Watch input by voice dictation, character keyboard, or quick prompts.
- Protocol v2 with strict schemas, stable request ids, durable idempotent prompt delivery, and redacted JSON logs.
- `zpr` reference CLI for every operation.

## Operations

All RPCs are `POST /v1/rpc` with envelope `{ "v": 2, "id", "op", "args" }` and bearer auth. (`/v1` is the HTTP route used by the implementation; the envelope protocol version is 2.) `GET /v1/health` is unauthenticated and returns only `{ "ok": true }`.

| Operation           | Args                                    | Success result                                                                                 |
| ------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `system.status`     | `{}`                                    | `{ hostname, uptimeSec, loadAvg[3], memory: { totalMB, availableMB }, battery \| null, time }` |
| `system.lockScreen` | `{}`                                    | `{ locked: true }`                                                                             |
| `t3.listThreads`    | `{}`                                    | `{ threads }`, at most 20; titles at most 60 chars                                             |
| `t3.sendPrompt`     | `{ threadId, text }`, text 1–2000 chars | `{ threadId, delivered: true, messageId }`                                                     |
| `t3.getReply`       | `{ threadId }`                          | `{ threadId, state, reply: null \| { text } }`, reply at most 1500 chars                       |

Errors use protocol codes such as `unauthorized`, `invalid_args`, `not_found`, `t3_unavailable`, `delivery_unknown`, and `timeout`. `delivered: true` means the T3 CLI accepted the message and returned a receipt; it does **not** mean the agent finished or replied.

## Delivery and idempotency guarantees

`t3.sendPrompt` is the only mutating operation with duplicate protection:

- Request ids are 1–64 URL-safe characters; generated ids are 16 characters. Clients reuse the same id when retrying one logical prompt.
- The helper stores send outcomes in durable SQLite (`stateFile`) indefinitely. Reusing the same id and same arguments replays the stored success or `delivery_unknown` error without invoking T3 again.
- In-flight duplicate requests join the same send. Reusing an id with different arguments is `invalid_args`.
- A durable claim is written before invoking T3. If the helper crashes or times out after the CLI may have accepted the prompt, the result is conservative `delivery_unknown`; check the thread before writing a new prompt. Unresolved claims are also retained indefinitely.
- `t3_unavailable` and `not_found` happen before acceptance is possible and clear the claim, so a later retry can proceed.
- The `zpr` CLI retries one ambiguous network/timeout/bad-response failure with the same id. The watch keeps one composed draft's id across manual retries; after `delivery_unknown` it deliberately points the user at **↻ Reply** instead of blind resending.

Helper RPC logs are one redacted JSON object per line, for example:

```text
{"time":"2026-01-01T12:00:00.000Z","id":"example-id","op":"t3.sendPrompt","outcome":"ok","idempotency":"miss"}
```

`idempotency` is `miss`, `cached`, or `inflight`. Tokens, prompt text, and reply text are redacted.

## Security model

- Random bearer tokens are at least 32 characters; `token generate` creates a mode-0600 file. `ZPR_TOKEN` can override the file for secret managers such as Infisical.
- Bearer comparison is constant-time over SHA-256 digests.
- The helper binds to loopback only; non-loopback `listenHost` values are rejected. The intended remote path is Tailscale-terminated HTTPS forwarding to loopback.
- The Zepp Side Service accepts only `https://` helper endpoints. The token stays in Zepp phone settings storage and is injected by the phone Side Service, never sent to the watch.
- Request bodies are capped (`maxBodyBytes`, default 8192, maximum 1 MiB) and decoded with strict schemas.
- External commands use fixed argv arrays without a shell. Prompt text is passed to T3 only on stdin.
- `t3ThreadAllowlist` can restrict which thread ids are visible and sendable; without it, every thread visible to the configured T3 project is allowed.
- Logs redact keys named/containing token, authorization, prompt, password, secret, plus exact `text` and `reply` keys.
- The example user service enables `NoNewPrivileges` and `PrivateTmp`.

This is a single-user private-tailnet design. It has no multi-user authorization model, no cloud audit trail, and no protection against someone who already possesses the bearer token.

## Requirements

- Linux/Ubuntu PC with a systemd/loginctl graphical session for locking; `/proc` and `/sys` for status/battery.
- Bun for development (tested with 1.4.5) and Node.js for Zeus CLI (tested with 26.13.1 in the Zepp toolchain spike).
- T3 CLI; v0.1.13 was verified. The configured project must be visible to that CLI.
- Tailscale on the PC and phone, with MagicDNS/HTTPS certificates available for the PC's tailnet name.
- Zepp OS watch with API_LEVEL 4.0+, the Zepp phone app, and developer mode for sideloading. Voice input is model/region dependent.

## Quick start

### 1. Install and verify

```sh
bun install
bun run check
bun run build
```

The build writes compiled binaries to `apps/helper/dist/zpr-helper` and `apps/cli/dist/zpr`, and watch packages to `apps/zepp/artifacts/round.zab` and `apps/zepp/artifacts/square.zab`.

### 2. Configure the helper

Create `~/.config/zepp-pc-remote/config.json`:

```sh
mkdir -p ~/.config/zepp-pc-remote
./apps/helper/dist/zpr-helper token generate ~/.config/zepp-pc-remote/token
```

```json
{
  "listenHost": "127.0.0.1",
  "port": 8787,
  "tokenFile": "~/.config/zepp-pc-remote/token",
  "stateFile": "~/.local/state/zepp-pc-remote/idempotency.sqlite",
  "t3Bin": "t3",
  "t3Project": "/home/you/code/your-project",
  "maxBodyBytes": 8192
}
```

Optional keys, validated exactly by `apps/helper/src/config.ts`:

| Key                 | Default                                            | Meaning                                                                       |
| ------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------- |
| `listenHost`        | `127.0.0.1`                                        | HTTP bind host; must be loopback                                              |
| `port`              | `8787`                                             | HTTP port, 1–65535                                                            |
| `tokenFile`         | `~/.config/zepp-pc-remote/token`                   | bearer token file, mode 0600 unless `ZPR_TOKEN` is set                        |
| `stateFile`         | `~/.local/state/zepp-pc-remote/idempotency.sqlite` | SQLite idempotency database                                                   |
| `t3Bin`             | `t3`                                               | T3 executable                                                                 |
| `t3Project`         | **required**                                       | T3 project id or path inside the project                                      |
| `t3ThreadAllowlist` | unset                                              | optional array of allowed thread ids                                          |
| `lockSessionId`     | unset                                              | optional loginctl session override; validated as the user's graphical session |
| `maxBodyBytes`      | `8192`                                             | RPC body cap, 1–1,048,576 bytes                                               |

Unknown config keys are rejected. `ZPR_CONFIG` selects another config path; `--config <path>` takes precedence.

### 3. Doctor and serve

```sh
./apps/helper/dist/zpr-helper doctor
./apps/helper/dist/zpr-helper serve
```

`doctor` is read-only: it validates config/token, runs `t3 --version`, resolves the graphical session, and prints the Tailscale hint. `serve` runs in the foreground.

### 4. Expose through Tailscale

On the PC, when ready, run the command printed by doctor:

```sh
tailscale serve --bg --https=443 http://127.0.0.1:8787
```

Use `https://<laptop>.<tailnet>.ts.net` as the helper endpoint. This document does not execute or verify Tailscale setup.

### 5. Use the CLI

```sh
./apps/cli/dist/zpr status --url https://<laptop>.<tailnet>.ts.net
./apps/cli/dist/zpr threads --url https://<laptop>.<tailnet>.ts.net
./apps/cli/dist/zpr send <threadId> "Summarize your progress" --url https://<laptop>.<tailnet>.ts.net
./apps/cli/dist/zpr reply <threadId> --url https://<laptop>.<tailnet>.ts.net
```

The CLI reads the same default token file. Alternatives are `--token-file <path>` or `ZPR_TOKEN`. Add `--json` for machine-readable envelopes. `zpr lock` really locks the graphical session:

```sh
./apps/cli/dist/zpr lock --url https://<laptop>.<tailnet>.ts.net
```

For a loopback-only local test, omit `--url`; the default is `http://127.0.0.1:8787`.

### 6. Optional systemd user service

The packaging unit expects the binary at `/usr/local/bin/zpr-helper`:

```sh
sudo install -m 0755 apps/helper/dist/zpr-helper /usr/local/bin/zpr-helper
install -Dm644 apps/helper/packaging/systemd/zpr-helper.service ~/.config/systemd/user/zpr-helper.service
systemctl --user daemon-reload
systemctl --user enable --now zpr-helper.service
journalctl --user -u zpr-helper.service -f
```

The unit runs `zpr-helper serve --config %h/.config/zepp-pc-remote/config.json` and restarts on failure.

### 7. Build and install the watch app

```sh
bun run --filter @zpr/zepp build
```

Then follow [apps/zepp/README.md](apps/zepp/README.md): use the generated `.zeus/` project for `zeus dev`/`zeus preview`, and set **Helper endpoint** and **Token** in the Zepp phone app's Settings page. No physical install has been verified yet.

## Repository layout

```text
.
├── packages/
│   ├── contract/      # protocol v2 envelopes, error codes, operation schemas, JSON Schema export
│   └── client-core/   # typed RpcClient, Transport interface, HTTP transport, ids, formatting, messages
├── apps/
│   ├── helper/        # Linux HTTP service, capabilities, auth, SQLite idempotency, systemd unit
│   ├── cli/           # zpr reference CLI and stable-id retry behavior
│   └── zepp/          # watch pages, ZML transport, phone Side Service, Settings App, Zeus build
├── docs/              # architecture, hardware limits, acceptance test, Zepp/T3 notes
└── package.json       # Bun workspace scripts
```

## Adding another watch brand

Use `apps/cli` as the smallest template:

1. Implement the `Transport` interface from `@zpr/client-core` for the watch/phone bridge: `send(request): Promise<unknown>`.
2. Reuse `RpcClient` and operation types from `@zpr/client-core`/`@zpr/contract`; do not fork operation names or envelope fields.
3. Preserve caller-supplied request ids across retries of the same logical `t3.sendPrompt`.
4. Keep platform-specific UI and validation out of `packages/`; the platform app should adapt its native input/output to the contract.

If the target runtime is too constrained for zod, follow the Zepp watch's smaller leaf-module/manual-envelope approach, with full validation in the phone-side or helper-side process.

## Development scripts

| Command                            | Purpose                                                    |
| ---------------------------------- | ---------------------------------------------------------- |
| `bun run lint`                     | Biome check                                                |
| `bun run format`                   | Biome check with fixes                                     |
| `bun run typecheck`                | strict TypeScript for every workspace                      |
| `bun run test`                     | Bun test suite                                             |
| `bun run build`                    | build all packages/binaries and both Zepp `.zab` artifacts |
| `bun run check`                    | lint + typecheck + tests                                   |
| `bun run schema`                   | print the protocol v2 JSON Schema document                 |
| `bun run --filter @zpr/zepp build` | build only the Zepp staging project and artifacts          |

## Limits

- Helper is Linux-specific; screen locking uses `loginctl` and requires exactly one resolvable graphical session or a valid `lockSessionId` override.
- It locks but never unlocks the screen.
- T3 integration depends on T3 CLI output shape; receipt or list/show changes can make operations fail closed.
- Round and square Zepp targets are built; band screens need layout work.
- Voice dictation varies by model/region and may require phone connectivity.
- Delivery dedupe for completed outcomes is indefinite but local to one helper database; it is not a distributed exactly-once guarantee.
- Phone locked/background behavior is controlled by Android/iOS and OEM battery policy, not by this repo.
- No physical watch/phone/simulator validation or acceptance-test execution has happened yet.

## Credits

Placeholder watch icons in `apps/zepp/assets/` originate from the Apache-2.0-licensed [zepp-health/zeppos-samples](https://github.com/zepp-health/zeppos-samples) project and should be replaced before distribution.
