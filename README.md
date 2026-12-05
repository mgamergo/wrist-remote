# Wrist Remote

Control your Linux PC and your [T3 Code](https://github.com/pingdotgg/t3code) agent threads from your wrist. Check the PC's status, lock its screen, pick a thread, dictate a prompt, and get a buzz when the agent replies.

![Watch screens: home, threads, thread, thinking, reply, status and lock](docs/design/watch-redesign.png)

Both ends are pluggable. A small, strictly typed protocol sits between watch apps and a helper on the PC, so a new watch platform is a transport and a UI, and a new host OS or agent backend is one module inside the helper.

## Platform support

**PC (host) operating system**

| Host OS | Status                                                                                   |
| ------- | ---------------------------------------------------------------------------------------- |
| Linux   | Supported. Needs a graphical systemd-logind session whose desktop honours `lock-session` |
| macOS   | Not part of the current release. May come soon                                           |
| Windows | Not part of the current release. May come soon                                           |

On macOS or Windows the helper refuses to start and `zpr-helper doctor` says why. If you want to add one, see [Adding a host OS](CONTRIBUTING.md#adding-a-host-os).

**Watch platforms**

| Watch platform    | Status                                                                         |
| ----------------- | ------------------------------------------------------------------------------ |
| Zepp OS (Amazfit) | Works. Verified on an Amazfit Active 2 (Round): UI, dictation, sending prompts |
| Reference CLI     | Works. `zpr` covers every operation and is the template for new clients        |
| Wear OS           | Not started. Contributions welcome                                             |
| Apple Watch       | Not started. Contributions welcome                                             |

**Integrations**

| Integration                   | Status                                                  |
| ----------------------------- | ------------------------------------------------------- |
| System status and screen lock | Always on                                               |
| T3 Code threads               | Optional. On when `t3Project` is set; drives the T3 CLI |

## How it works

```mermaid
flowchart LR
  watch["Watch app\n(Zepp OS today)"]
  phone["Phone bridge\n(Zepp Side Service)"]
  ts["tailscale serve\nHTTPS :443 → HTTP :8787"]
  helper["zpr-helper\n127.0.0.1:8787"]
  system["Linux session\nloginctl · /proc · /sys"]
  t3["T3 CLI"]
  db[("SQLite idempotency store")]

  watch -->|"BLE"| phone
  phone -->|"HTTPS + bearer token"| ts
  ts -->|"loopback HTTP"| helper
  helper --> system
  helper --> t3
  helper --> db
```

- **Helper** (`apps/helper`): a loopback-only HTTP service on the PC. Its features are capability modules: the Linux system module reads status from `/proc` and `/sys` and locks the screen with `loginctl`; the T3 module drives T3 through its CLI.
- **Tailscale** carries the traffic. `tailscale serve` terminates HTTPS on your private tailnet and forwards to the helper, so nothing is exposed to the internet.
- **Phone bridge** holds the endpoint and bearer token and makes the HTTPS calls. The token never reaches the watch.
- **Watch app** is the UI. On Zepp OS it talks to the phone over BLE.

## Features

- Voice-first thread screen with an animated orb that shows sending, delivered, thinking and reply states. Native widget animations run at the display's 60 Hz.
- After a prompt is delivered, the watch follows the thread and buzzes when the reply arrives.
- T3 thread list, newest first, with live threads highlighted.
- PC status as activity-style rings: battery, memory and load, plus hostname and uptime.
- Hold-to-lock: a ring fills over 1.5 s and releasing early cancels.
- Input by voice dictation, keyboard, or quick prompts.
- Prompt delivery is idempotent. Retries with the same request id never send a prompt twice.
- Redacted JSON logs: tokens, prompts and replies never reach the log.

## Quick start

You need a Linux PC with a graphical systemd session, [Bun](https://bun.sh), Tailscale on both the PC and your phone, and the T3 CLI if you want the thread features. For the Zepp OS client you also need Node.js for the Zeus CLI, the Zepp phone app in developer mode, and a watch with API level 4.0 or newer.

### 1. Install and verify

```sh
bun install
bun run check   # lint, typecheck, tests
bun run build
```

The build writes `apps/helper/dist/zpr-helper`, `apps/cli/dist/zpr`, and the watch packages `apps/zepp/artifacts/round.zab` and `square.zab`.

### 2. Configure the helper

```sh
mkdir -p ~/.config/zepp-pc-remote
./apps/helper/dist/zpr-helper token generate ~/.config/zepp-pc-remote/token
```

Create `~/.config/zepp-pc-remote/config.json`:

```json
{
  "listenHost": "127.0.0.1",
  "port": 8787,
  "tokenFile": "~/.config/zepp-pc-remote/token",
  "stateFile": "~/.local/state/zepp-pc-remote/idempotency.sqlite",
  "t3Bin": "t3",
  "t3Project": "/home/you/code/your-project"
}
```

| Key                 | Default                                            | Meaning                                                |
| ------------------- | -------------------------------------------------- | ------------------------------------------------------ |
| `listenHost`        | `127.0.0.1`                                        | Bind host; must be loopback                            |
| `port`              | `8787`                                             | HTTP port                                              |
| `tokenFile`         | `~/.config/zepp-pc-remote/token`                   | Bearer token file, mode 0600 unless `ZPR_TOKEN` is set |
| `stateFile`         | `~/.local/state/zepp-pc-remote/idempotency.sqlite` | SQLite idempotency database                            |
| `t3Bin`             | `t3`                                               | T3 executable                                          |
| `t3Project`         | unset                                              | T3 project id or a path inside it. Unset turns T3 off  |
| `t3ThreadAllowlist` | unset                                              | Optional array of thread ids the watch may see and use |
| `lockSessionId`     | unset                                              | Optional `loginctl` session override (Linux)           |
| `maxBodyBytes`      | `8192`                                             | Request body cap, up to 1 MiB                          |

Unknown keys are rejected. Without `t3Project`, the `t3.*` operations answer `t3_unavailable` and everything else works. `ZPR_CONFIG` or `--config <path>` selects another config file. The `zpr` and `zepp-pc-remote` names in binaries and paths predate the project's rename and are kept so existing installs keep working.

### 3. Check and run

```sh
./apps/helper/dist/zpr-helper doctor   # read-only: config, token, T3, graphical session
./apps/helper/dist/zpr-helper serve
```

To run it as a systemd user service instead:

```sh
sudo install -m 0755 apps/helper/dist/zpr-helper /usr/local/bin/zpr-helper
install -Dm644 apps/helper/packaging/systemd/zpr-helper.service ~/.config/systemd/user/zpr-helper.service
systemctl --user daemon-reload
systemctl --user enable --now zpr-helper.service
```

### 4. Expose it on your tailnet

```sh
tailscale serve --bg --https=443 http://127.0.0.1:8787
```

Your helper endpoint is now `https://<pc>.<tailnet>.ts.net`, reachable only from your tailnet.

### 5. Try it from the CLI

```sh
URL=https://<pc>.<tailnet>.ts.net
./apps/cli/dist/zpr status --url $URL
./apps/cli/dist/zpr threads --url $URL
./apps/cli/dist/zpr send <threadId> "Summarize your progress" --url $URL
./apps/cli/dist/zpr reply <threadId> --url $URL
./apps/cli/dist/zpr lock --url $URL   # really locks the screen
```

The CLI reads the same token file; `--token-file` or `ZPR_TOKEN` override it, and `--json` prints raw envelopes.

### 6. Install the Zepp OS app

```sh
bun run --filter @zpr/zepp build
cd apps/zepp/.zeus
zeus preview   # scan the QR code with the Zepp app in developer mode
```

Then open the app's Settings page in the Zepp phone app and set **Helper endpoint** to your `https://…ts.net` URL and **Token** to the contents of your token file. See [apps/zepp/README.md](apps/zepp/README.md) for the simulator, other watch models, and the screen-by-screen UI.

## Extending it

[CONTRIBUTING.md](CONTRIBUTING.md) has step-by-step guides for each kind of extension:

- **A watch platform** (Wear OS, Apple Watch, …). TypeScript runtimes reuse `@zpr/client-core`; anything else implements the protocol from [`docs/protocol.schema.json`](docs/protocol.schema.json).
- **A host OS** (macOS, Windows). Implement `SystemCapability` in `apps/helper/src/capabilities/system/<os>/`.
- **Another way to reach T3, or another agent tool.** Implement `T3Capability`, or propose a new operation namespace.
- **A new operation.** Add it to the contract; the helper won't compile until it's wired to a capability.

## Protocol

All calls are `POST /v1/rpc` with a bearer token and the envelope `{ "v": 2, "id", "op", "args" }`. `GET /v1/health` is unauthenticated and returns only `{ "ok": true }`. The full JSON Schema is committed at [`docs/protocol.schema.json`](docs/protocol.schema.json); `bun run schema` regenerates it and a test fails if it drifts.

| Operation           | Args                               | Result                                                                                 |
| ------------------- | ---------------------------------- | -------------------------------------------------------------------------------------- |
| `system.status`     | `{}`                               | `{ hostname, uptimeSec, loadAvg[3], memory: { totalMB, availableMB }, battery, time }` |
| `system.lockScreen` | `{}`                               | `{ locked: true }`                                                                     |
| `t3.listThreads`    | `{}`                               | `{ threads }`, at most 20                                                              |
| `t3.sendPrompt`     | `{ threadId, text }`, 1–2000 chars | `{ threadId, delivered: true, messageId }`                                             |
| `t3.getReply`       | `{ threadId }`                     | `{ threadId, state, reply: null \| { text } }`, reply at most 1500 chars               |

Errors carry codes such as `unauthorized`, `invalid_args`, `not_found`, `t3_unavailable`, `delivery_unknown` and `timeout`. `delivered: true` means T3 accepted the message, not that the agent has replied.

### Delivery guarantees

`t3.sendPrompt` is the only mutating operation that needs duplicate protection:

- The helper stores each send outcome in SQLite. Repeating a request id with the same arguments replays the stored result without calling T3 again. The same id with different arguments is `invalid_args`.
- Concurrent duplicates join the in-flight send.
- A claim is written before T3 is called. If the helper crashes or times out after T3 may have accepted the prompt, the answer is `delivery_unknown`. Check the thread before writing a new prompt; the watch offers to read the reply instead of resending.
- `t3_unavailable` and `not_found` happen before T3 can accept anything, so they clear the claim and a retry can proceed.

## Security

- The helper binds to loopback only and rejects any other `listenHost`. Remote access goes through Tailscale's HTTPS.
- Bearer tokens are at least 32 random characters, stored mode 0600, and compared in constant time. `ZPR_TOKEN` lets a secret manager supply them.
- The phone bridge only accepts `https://` endpoints, and the token stays on the phone.
- Request bodies are size-capped and decoded with strict schemas.
- External commands run from fixed argument arrays without a shell. Prompt text reaches T3 only on stdin.
- `t3ThreadAllowlist` limits which threads are visible and sendable.
- Logs redact tokens, authorization headers, prompts, passwords, secrets and reply text.

This is a single-user design for a private tailnet. Anyone holding the bearer token can do everything the watch can.

## Repository layout

```text
packages/
  contract/        protocol envelopes, error codes, operation schemas
  client-core/     typed RpcClient, Transport interface, HTTP transport
apps/
  helper/          PC service
    src/http/          HTTP server and bearer auth
    src/rpc/           dispatcher, errors, idempotent sends (SQLite)
    src/capabilities/  feature modules, wired together in index.ts
      system/            SystemCapability; linux/ is the only host today
      t3/                T3Capability; cli.ts drives the T3 CLI
    packaging/         systemd user unit
  cli/             zpr reference CLI
  zepp/            Zepp OS watch app, phone Side Service, settings page
docs/              architecture, protocol schema, design, platform notes
```

## Development

| Command                             | Purpose                                |
| ----------------------------------- | -------------------------------------- |
| `bun run check`                     | Lint, typecheck and tests              |
| `bun run lint` / `bun run format`   | Biome check, with fixes for `format`   |
| `bun run typecheck`                 | Strict TypeScript for every workspace  |
| `bun run test`                      | Bun test suite                         |
| `bun run build`                     | Helper and CLI binaries, Zepp packages |
| `bun run --filter @zpr/zepp assets` | Regenerate the watch's PNG assets      |
| `bun run schema`                    | Regenerate `docs/protocol.schema.json` |

## Limits

- The helper runs on Linux only in this release; macOS and Windows aren't supported yet. Locking needs `loginctl` and one resolvable graphical session, or `lockSessionId`. It locks but never unlocks.
- T3 support depends on the T3 CLI's output format; if that changes, operations fail closed.
- The Zepp app builds round and square targets. Band-shaped screens need layout work.
- Dictation depends on the watch model, region and phone connection.
- Phone background behaviour is up to Android or iOS battery policy. The locked-phone acceptance test in [docs/acceptance-test.md](docs/acceptance-test.md) hasn't been run yet.

## Contributing and security

Contributions are welcome; start with [CONTRIBUTING.md](CONTRIBUTING.md). Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Credits and license

The placeholder app icons in `apps/zepp/assets/*/icon.png` come from the Apache-2.0-licensed [zepp-health/zeppos-samples](https://github.com/zepp-health/zeppos-samples).

Released under the [MIT License](LICENSE).
