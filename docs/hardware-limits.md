# Hardware and platform limits

Phone OS, watch model, and region are user/configuration choices. Nothing in this file is a guarantee of locked-phone background behavior; run [acceptance-test.md](acceptance-test.md) before trusting it.

## Watch model and input

The app targets **Zepp OS API_LEVEL 4.0+** because the system keyboard starts at 4.0.

| Input path                          | Requirement                               | Notes                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Voice dictation (`inputType.VOICE`) | API_LEVEL 4.0+, plus model/region support | Verified on an Amazfit Active 2 (round). The app requests `VOICE` directly and retries with the character keyboard only if `createKeyboard` throws. It does not use `keyboard.checkVoiceInputAvailable()`, which returned `false` from an app page on a watch where dictation works. Expect failure when the phone has no data connection. |
| Text keyboard (`inputType.CHAR`)    | API_LEVEL 4.0+                            | Built-in keyboard languages documented by Zepp: EN, FR, DE, IT, PT, ES, plus symbols/emoji.                                                                                                                                                                                                                                                |
| Canned prompts                      | none                                      | Always available; edit `CANNED_PROMPTS` in `apps/zepp/src/watch/pages/thread.ts`.                                                                                                                                                                                                                                                          |

Sources: [system keyboard](https://docs.zepp.com/docs/reference/device-app-api/newAPI/ui/widget/SYSTEM_KEYBOARD/), [keyboard introduction](https://docs.zepp.com/docs/guides/keyboard/intro/), [richer API_LEVEL 4.2 keyboard](https://docs.zepp.com/docs/reference/device-app-api/newAPI/ui/keyboard/).

Dictation is verified on an Amazfit Active 2 (round). The behavior on models or regions without voice is still unverified: the firmware may throw (handled), cancel, or show its own keyboard. In that case, choose **Type** or **Canned**.

## Phone OS differences

### Android

- Battery optimization is the most likely breakage. If the Zepp app is “optimized”, Android can kill or freeze the process hosting the Side Service minutes after lock. Set Settings → Apps → Zepp → Battery → **Unrestricted**.
- OEM ROMs (Xiaomi/MIUI, Samsung, Oppo/Vivo, Huawei and others) may add background-activity, auto-start, or power-manager killers. All must allow Zepp. [dontkillmyapp.com](https://dontkillmyapp.com/) has per-OEM recipes.
- BLE normally stays connected while locked if the Zepp process remains alive, but Zepp does not document precise Side Service background guarantees.
- Treat aggressive OEM ROMs as a risk until the physical acceptance test passes.

### iOS

- iOS suspends most app work in the background. Core Bluetooth background behavior is controlled by the Zepp app and iOS, not by this project.
- The first request after a long locked period may be slow or fail while iOS wakes Zepp; a retry may succeed.
- Tailscale must be the active VPN and connect-on-demand should be enabled.

## Tailscale on the phone

- The phone's Tailscale must be connected or no request reaches the PC.
- Android: consider system VPN settings → Tailscale → **Always-on VPN**.
- iOS: enable Tailscale connect-on-demand.
- The PC must be online on the same tailnet. MagicDNS names such as `<host>.<tailnet>.ts.net` resolve only while Tailscale is up.
- The Side Service accepts only `https://` endpoints. The intended setup is Tailscale HTTPS to the PC's tailnet name, forwarding to the loopback helper.

## Latency and timeouts

Worst case is: watch wake → BLE → Zepp app wake → cellular radio → Tailscale → PC helper. Budget several seconds, especially for the first request after idle.

- Helper operation timeout: **12 seconds**.
- Zepp Side Service fetch timeout: **20 seconds**.
- CLI HTTP timeout: **10 seconds**.

Retrying a prompt is not always safe as a new logical message. Reuse the same request id only for the same composed prompt; after `delivery_unknown`, inspect the thread/reply before creating a new prompt.

## Locked phone in a pocket

Expected path: watch app → ZML/BLE → Zepp Side Service in the background → HTTPS over Tailscale → helper. Known pitfalls, in likely order:

1. Android/OEM killed the Zepp app — watch shows a connection/network error.
2. Tailscale on the phone disconnected — same symptom.
3. iOS has not woken Zepp yet — first request times out, retry can work.
4. Voice dictation unavailable in the model/region or offline — use text/canned input.

## Screen shapes

The built targets are:

- round: `st: "r"`, `dw: 480`, design width 480
- square: `st: "s"`, `dw: 390`, design width 390

The UI uses a centered single-column layout scaled with `px()` and short truncated strings. Band screens (`st: "b"`) are not built; adding one requires a new target and layout validation.
