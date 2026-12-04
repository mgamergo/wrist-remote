# Acceptance test — locked phone on cellular

> **STATUS: NOT EXECUTED.** This test has never been run. There is no physical watch/phone/simulator evidence in this repository. Every step below is a procedure to run later, not a claim of success.

## Goal

Prove the full path works while away from home:

```text
watch ⇄ BLE ⇄ Zepp app Side Service (phone locked, pocket, cellular only)
      ⇄ HTTPS over Tailscale ⇄ Ubuntu helper at home
```

## Setup before leaving home

1. PC: helper running, Tailscale connected, reachable as `https://<laptop>.<tailnet>.ts.net`.
2. PC: record reference values (`hostname`, `uptime`, `free -m`) for later comparison.
3. Phone: Tailscale connected; always-on/connect-on-demand enabled.
   - Android: Zepp battery = **Unrestricted**; OEM auto-start/background permission allowed.
   - iOS: Tailscale VPN-on-demand enabled.
4. Zepp app Settings for PC Remote: endpoint `https://<laptop>.<tailnet>.ts.net`, token = helper token.
5. Watch: PC Remote installed through developer mode and paired to the phone.
6. T3: prepare a recognizable thread in the configured project and record its id.
7. Open T3 on the PC or another tailnet device so message arrivals can be counted exactly.

Then simulate being away:

8. Phone: turn Wi-Fi **off**; use cellular only. Confirm Tailscale remains connected.
9. Phone: lock it and put it in a pocket/bag. Do not touch it again until the test ends.

## Test steps

### 1. PC status — `system.status`

- Watch: open PC Remote → **Status**.
- **Pass:** within about 20 seconds, hostname, uptime, load, memory, and battery (if present) plausibly match the PC values recorded before leaving.
- **Fail:** an error, a hang past timeout, or stale/wrong data presented as current.
- Record time-to-display and shown values.

### 2. Lock screen — `system.lockScreen`

- **2a:** Watch: Lock → press the lock button and release before the ring completes. Pass = the ring resets and the PC session is not locked.
- **2b:** Watch: Lock → hold the lock button until the ring completes (1.5 s). Pass = the watch buzzes and shows “Locked”, and the PC graphical session is actually locked when checked later or observed remotely.
- Record whether the early release cancelled the lock, and the final lock state.

### 3. Prompt delivery acknowledgement — `t3.sendPrompt`

- Watch: T3 threads → prepared thread → dictate or type a unique nonce, for example `acceptance-test nonce 7f3a9`.
- Send it. The canned-prompt button can be smoke-tested separately, but its fixed text does not satisfy this nonce-uniqueness requirement because the current watch UI cannot edit a canned prompt after inserting it.
- **Pass:** watch shows **Delivered ✓** and exactly one copy of the nonce message appears in the T3 thread.
- Any outcome other than a true receipt-backed `delivered: true` is a failure for this step, even if text happened to arrive.
- Record nonce, time-to-ack, and T3 message count.

### 3b. Duplicate/retry idempotency check

The intended behavior is: retries of one composed prompt reuse the same request id, and the helper dedupes `t3.sendPrompt` by that id.

#### Full watch-path attempt

1. Send a second unique nonce prompt.
2. If the first attempt ends in a retryable state (`network`, `timeout`, or `bad_response`), tap **Send** again without editing the text. The watch state machine keeps the same request id for that draft.
3. **Pass:** exactly one copy appears in T3 despite duplicate transport attempts.
4. If the watch reports **delivery_unknown**, do not blind-resend. Tap **↻ Reply**/inspect the thread first; the draft is intentionally cleared. Use a new nonce for any later prompt.

A retryable failure may be hard to induce on demand without touching the phone. If it cannot be induced, record that the watch-path duplicate case remains untested rather than weakening the criterion.

#### Deterministic helper-level supplement

From a trusted machine, send the same protocol v2 request twice with the same id (do not reuse an id used for different text):

```sh
curl -sS \
  -H "authorization: Bearer $ZPR_TOKEN" \
  -H "content-type: application/json" \
  --data '{"v":2,"id":"acceptance-dupe-1","op":"t3.sendPrompt","args":{"threadId":"<thread-id>","text":"acceptance duplicate nonce 81c2"}}' \
  https://<laptop>.<tailnet>.ts.net/v1/rpc
```

Run the identical command twice. **Pass:** exactly one copy appears in T3. The first response is normally a success; the second replays the stored outcome.

Inspect helper logs. They are one redacted JSON object per RPC, with this actual shape:

```json
{"time":"2026-01-01T12:00:00.000Z","id":"acceptance-dupe-1","op":"t3.sendPrompt","outcome":"ok","idempotency":"miss"}
{"time":"2026-01-01T12:00:01.000Z","id":"acceptance-dupe-1","op":"t3.sendPrompt","outcome":"ok","idempotency":"cached"}
```

Possible `idempotency` values are:

- `miss`: first new claim/send attempt
- `cached`: completed outcome replay or an existing persisted claim
- `inflight`: duplicate joined an in-memory attempt still running

When foregrounded, copy stderr. Under the example user service:

```sh
journalctl --user -u zpr-helper.service -o cat
```

Logs must not contain the token, prompt text, or reply text. **Fail:** two T3 copies, a different id for the same logical retry, or sensitive text in logs.

### 4. Reply — `t3.getReply`

- Arrange for the thread to produce a reply (for example, ask for a concise status summary).
- **Automatic:** after the delivery in step 3, leave the thread page open. Pass = the orb shows Thinking, then the watch buzzes and opens the reply when T3 finishes.
- **Manual:** Watch: `⋯` → **Read reply**.
- **Pass:** displayed state and latest assistant reply text (truncated to the contract limit if necessary) match T3. If there is no assistant reply yet, the watch shows the empty/no-reply state rather than an error.
- Record shown text versus actual reply.

## Overall pass/fail

- **PASS:** steps 1, 2a, 2b, 3, 3b, and 4 pass while the phone remains locked/untouched and Wi-Fi remains off.
- **FAIL:** any step fails, requires touching/unlocking the phone, or requires Wi-Fi. Diagnose using [hardware-limits.md](hardware-limits.md).

## Evidence to record

- Watch model and API_LEVEL; phone OS/version/OEM skin; Zepp app version.
- Tailscale versions on phone/PC and evidence the VPN stayed connected.
- Photos/screenshots of watch results, helper JSON logs, and T3 transcript/message counts.
- Latency per operation.
- Whether voice dictation worked in this model/region; if not, which manual or automatic input fallback was used.

## Expected soft spots

These are not automatic passes, but they are useful diagnostic data rather than surprising failures:

- first request after long iOS idle may time out once and succeed on retry;
- voice input may be unavailable and force text/canned input;
- a heavily customized Android ROM may require additional OEM battery exemptions.
