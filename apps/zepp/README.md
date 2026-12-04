# @zpr/zepp

Zepp OS watch app, phone Side Service, and Settings App for Zepp PC Remote. The watch talks to the Side Service over ZML/BLE; only the Side Service talks to the helper over HTTPS.

## Commands

```sh
bun run --filter @zpr/zepp typecheck
bun run --filter @zpr/zepp test
bun run --filter @zpr/zepp build
bun run --filter @zpr/zepp assets   # regenerate assets/*/ui/*.png after palette or catalog changes
```

`build` transpiles the strict TypeScript sources with Bun into the gitignored `.zeus/` staging project, verifies that watch bundles do not contain zod, then runs Zeus for both default targets. It asserts that `dist/*.zab` exists because Zeus can print an error while exiting 0. Final packages are written to `artifacts/round.zab` and `artifacts/square.zab`.

## Simulator and watch install

- Simulator: run `zeus dev` from the generated `.zeus/` directory after `bun run --filter @zpr/zepp build`. The official simulator and developer bridge require GUI login/setup.
- Real watch: run `zeus preview` from `.zeus/` and scan the QR code with the Zepp phone app in developer mode.

## Watch UI

The design is `docs/design/watch-redesign.html`. Layouts use 480 × 480 design coordinates and are scaled to the device by `ui/screen.ts`.

- **Home:** breathing orb, PC hostname and status line, plus Threads, Status and Lock buttons.
- **Threads:** pill cards from `SCROLL_LIST`. Running threads get an ember background and dot.
- **Thread:** voice first.
  - Mic dictates and ✕ leaves. `⋯` opens Type, Quick prompt and Read reply.
  - A draft shrinks the orb and shows the text; tap the text to edit it.
  - After a real delivery receipt the orb flashes Delivered, then Thinking. The page polls `t3.getReply` every 4 s.
  - When the reply arrives the watch buzzes and opens the reply. Polling stops after 10 minutes or 4 consecutive errors, and when the page closes.
  - `delivery_unknown` shows a red orb and a ✓ button that reads the reply instead of resending.
- **Status:** battery, memory and load rings sweep in. Tap the hostname to refresh. The load ring is full at a 1-minute load of 4.
- **Lock:** hold the lock button for 1.5 s while the ring fills. Releasing early cancels.

Pure logic lives in `src/watch/lib` with colocated tests. `src/watch/ui` holds the thin widget, motion and orb adapters.

## Settings fields

Open this app's Settings page inside the Zepp phone app:

- **Helper endpoint**: `https://<laptop>.<tailnet>.ts.net` (must be HTTPS; normally a Tailscale MagicDNS name with a certificate)
- **Token**: the helper bearer token (at least 32 characters)

Both values stay in Zepp phone settings storage. The token is injected only by the phone Side Service and is never sent to the watch.

## Targets and adding watch models

`app.json` currently has separate `round` and `square` targets using Zepp's v3 screen-feature platforms:

- round: `{ "st": "r", "dw": 480 }`, design width 480
- square: `{ "st": "s", "dw": 390 }`, design width 390

`scripts/build.ts` maps those keys to the Zeus device names `Amazfit Active 2 (Round)` and `Amazfit Active 2 (Square)` because `zeus build -t` requires a concrete device name. To add another model or shape:

1. Add/copy a target in `app.json` with the right `st`, `dw`, `designWidth`, and `assets/<target>.<st>/icon.png` directory.
2. Add a matching `{ key, deviceName }` entry in `scripts/build.ts`; use a device name printed by Zeus.
3. For model-specific targeting instead of screen-feature targeting, replace `platforms` with `{ "name", "deviceSource" }` entries from Zepp's official device list.

The app requires API_LEVEL 4.0+ for the system keyboard. Dictation is verified on an Amazfit Active 2 (round). If `createKeyboard` throws, the app retries with the character keyboard. Typing and quick prompts are always available from `⋯`.

## Icon attribution

The placeholder `assets/*/icon.png` files originate from the Apache-2.0-licensed `zepp-health/zeppos-samples` project (as carried forward from the reviewed prototype). Replace them before distribution.
