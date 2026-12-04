# Zepp OS API and toolchain notes

External facts and source links come from research performed on 2026-12-04. Repository-specific statements were checked against the current implementation. Items marked **UNVERIFIED** remain assumptions or platform behavior that official Zepp documentation does not settle.

## API level and `app.json`

- Zepp OS APIs are versioned by `API_LEVEL`, not marketing OS version. Source: <https://docs.zepp.com/llms.txt>
- The app targets API_LEVEL **4.0** (`compatible`, `target`, and `minVersion`) because the system keyboard is available from 4.0. Source: <https://docs.zepp.com/docs/reference/device-app-api/newAPI/ui/widget/SYSTEM_KEYBOARD/>
- `configVersion: "v3"` is current. Source: <https://docs.zepp.com/docs/reference/app-json/>
- Targets contain `module`, `platforms`, and `designWidth`. Source: <https://docs.zepp.com/docs/guides/best-practice/code-adaptations-for-new-devices/>
- Zepp supports legacy per-model `{ name, deviceSource }` platforms and v3 screen-feature platforms such as `{ "st": "r"|"s"|"b", "dw": ... }`. Sources: <https://docs.zepp.com/docs/guides/framework/device/screen-adaption/>, [official fetch-api sample](https://github.com/zepp-health/zeppos-samples/blob/main/application/3.0/fetch-api/app.json)
- Current implementation uses **separate** `round` and `square` targets:
  - `round`: `platforms: [{ "st": "r", "dw": 480 }]`, design width 480
  - `square`: `platforms: [{ "st": "s", "dw": 390 }]`, design width 390
- `designWidth` scales `px()`: `px(x) = ceil(x / designWidth * DEVICE_WIDTH)`. Source: <https://docs.zepp.com/docs/guides/best-practice/multi-screen-adaption/>
- **UNVERIFIED:** mixing legacy and screen-feature platform styles in one target. The project does not need that behavior.

## BLE messaging: use ZML

Chosen approach: `@zeppos/zml` (`BasePage` on watch, `BaseSideService` on phone), not raw `@zos/ble`.

Why:

- Zepp's architecture documentation says the underlying BLE API is not user-friendly and points to ZML. Source: <https://docs.zepp.com/docs/guides/architecture/arc/>
- Raw device BLE/side-service messaging handles binary data and requires manual framing/serialization. Sources: <https://docs.zepp.com/docs/reference/side-service-api/messaging/>, <https://docs.zepp.com/docs/guides/best-practice/bluetooth-communication/>
- ZML provides the `this.request()`/`onRequest` shape used by official samples. Sample: <https://github.com/zepp-health/zeppos-samples/tree/main/application/3.0/fetch-api>

Current implementation hides ZML behind `createZmlTransport`: watch pages send `{ method: "RPC", params: <protocol envelope> }`; the Side Service handles `onRequest` and answers through `res(null, body)`.

## Side Service fetch and settings

- Side Service `fetch()` uses a nonstandard object form `{ url, method, headers, body }`. Depending on model/runtime, `res.body` may be a JSON string or already-parsed object; `parseZeppFetchBody` handles both. Source: <https://docs.zepp.com/docs/reference/side-service-api/fetch/>
- **UNVERIFIED:** `AbortController`/signal support. The implementation uses `Promise.race` for its 20-second timeout instead.
- **UNVERIFIED:** whether plain HTTP is accepted by every runtime. Irrelevant for this app because the Settings/Side Service path requires `https://`.
- `settingsStorage` persists key/value pairs in the Zepp phone app and is shared by Settings App and Side Service. Source: <https://docs.zepp.com/docs/reference/app-settings-api/settings-storage/>
- Settings pages register with `AppSettingsPage({ build(props) })` and RenderFunc components. Sources: <https://docs.zepp.com/docs/guides/framework/app-settings/register/>, <https://docs.zepp.com/docs/guides/framework/app-settings/ui-intro/>
- Current keys are `endpoint` and `token`. The token is read only by the Side Service.
- **UNVERIFIED:** exact support for every `TextInput` prop used (`type: "password"`, `placeholder`). Official docs clearly support `TextInput({ label })`; unsupported extra props are expected to degrade harmlessly, but this needs device/app testing.

## Keyboard and voice input

- `createKeyboard({ inputType, text?, onComplete, onCancel })` is API_LEVEL 4.0+. Result text is `result.data`; `deleteKeyboard()` closes it. Source: <https://docs.zepp.com/docs/reference/device-app-api/newAPI/ui/widget/SYSTEM_KEYBOARD/>
- `inputType` includes `EMOJI`, `NUM`, `CHAR`, and `VOICE` at 4.0; `JSKB` arrives later. API_LEVEL 4.2 adds the richer `keyboard` export from `@zos/ui`, including `keyboard.checkVoiceInputAvailable()`. The app targets 4.0 and accesses `@zos/ui` through a namespace import so the optional 4.2 `keyboard` object can be feature-detected instead of becoming a hard named import on 4.0. Source: <https://docs.zepp.com/docs/reference/device-app-api/newAPI/ui/keyboard/>
- Voice availability varies by region and device model; built-in text keyboard languages are limited. Source: <https://docs.zepp.com/docs/guides/keyboard/intro/>
- **UNVERIFIED on hardware:** exact unsupported-voice behavior per model. Current code uses a negative `checkVoiceInputAvailable()` result where the API exists, and otherwise retries with `CHAR` only when `createKeyboard` throws; cancel/silent failure paths are not automatically proven and may require the user to choose `CHAR`.

## Side Service background behavior

- Side Services have no UI and use `AppSideService({ onInit, onRun, onDestroy })`. Sources: <https://docs.zepp.com/docs/guides/framework/side-service/intro/>, <https://docs.zepp.com/docs/guides/framework/side-service/register/>
- **UNVERIFIED by Zepp docs:** precise locked-phone execution guarantees on Android/iOS. Doze, OEM battery killers, and iOS background tasking are phone-OS behaviors outside Zepp's documented API. See [hardware-limits.md](hardware-limits.md) and treat physical acceptance testing as mandatory.

## TypeScript and Zeus CLI toolchain

Verified in the 2026-12-04 spike and reflected in `apps/zepp/scripts/build.ts`:

- Zeus/zpm does **not** compile TypeScript entry points directly. Its compiler looks for concrete `.js` files; a native TS probe failed first with `The app.js file must be included in the project`, then with a missing generated `page/home.js`.
- One failure printed an error but exited 0. Production builds therefore must assert that `dist/*.zab` exists; the current build script does.
- `zeus build -t` expects a concrete device name, not a target key. Current mappings are `round` → `Amazfit Active 2 (Round)` and `square` → `Amazfit Active 2 (Square)`.
- The working pipeline is: strict TS sources → per-entry `bun build --target=browser --format=esm --packages=bundle --external=@zos/*` → generated `.zeus/` project → `zeus build` → `.zab`.
- Zeus then performs its own Rollup/ES2015 transform, PNG/TGA conversion, and QuickJS bytecode packaging. `.zab` files are zip containers.
- Current builds passed and produced both `apps/zepp/artifacts/round.zab` and `square.zab` on 2026-12-04. Observed sizes vary slightly between builds (about 145.5 KB), so artifact existence is the stable verification signal.
- Zeus CLI is a Node executable (`#!/usr/bin/env node`), so Node is a development requirement even though the rest of the workspace is Bun-first.

Useful source/package links:

- `@zeppos/zpm`: <https://www.npmjs.com/package/@zeppos/zpm>
- `app.json` reference: <https://docs.zepp.com/docs/reference/app-json/>
- simulator downloads: <https://docs.zepp.com/docs/guides/tools/simulator/download/>
- developer bridge: <https://docs.zepp.com/docs/guides/faq/developer-bridge-mode/>

## Type definitions and strict TypeScript

- Watch/device `@zos/*` declarations come from `@zeppos/device-types`. Sources: <https://www.npmjs.com/package/@zeppos/device-types>, <https://docs.zepp.com/docs/guides/tools/npm/>, <https://docs.zepp.com/docs/guides/version-info/new-api/>
- ZML ships `zml.d.ts` in `@zeppos/zml`, but subpath exports do not expose it cleanly to `moduleResolution: "Bundler"`; the app includes the file explicitly in `tsconfig.include`. Source: <https://github.com/zepp-health/zml>
- No official npm type package was found for `AppSideService`, object-form Side Service `fetch`, `AppSettingsPage`, Settings components, or `settingsStorage`; local declarations live in `apps/zepp/src/types/zepp-globals.d.ts`.
- `@types/zeppos__zml` does not exist; `docs.zepp.com/llms.txt` references `@zeppos/device-api-typings`, but that package returned npm 404 during research. Use `@zeppos/device-types`.
- The Zepp tsconfig is strict, uses `target: "ES2015"`, `lib: ["ES2015", "ES2020.BigInt"]`, and `skipLibCheck: false`. The BigInt lib is needed because device-type Buffer declarations reference it.
- ZML types contain weak/`any` boundaries. Project-owned adapters such as `ZmlRequester` and `Transport` keep that weakness localized.

## zod on Zepp

Spike measurements before Zeus minification/QJSC:

| entry        | baseline | zod/mini delta | full zod delta |
| ------------ | -------: | -------------: | -------------: |
| watch page   |  6,548 B |      +36,279 B |     +170,231 B |
| Side Service | 27,273 B |      +36,207 B |     +170,159 B |

Both zod entry points could be bundled and passed a local QuickJS 2020-07-05 pure-parse probe, even with the global `Function` constructor disabled. That is useful evidence, not firmware proof. Full zod contains a dynamic-code/JIT probe with fallback; zod/mini did not show that path in the scanned bundle.

Current decision: **no zod runtime in watch bundles**. The watch does compile-time typing plus manual envelope shape checks. The phone Side Service and helper perform zod-backed validation. `apps/zepp/scripts/build.ts` fails the build if zod markers appear in any watch bundle.

Official JavaScript capability documentation is inconsistent: the device JS-support page says ES6 with no Promise/timers, while migration docs and official ZML/examples rely on timers/promises. Source: <https://docs.zepp.com/docs/guides/framework/device/js-support/>. Treat exact firmware capabilities as unverified until simulator/device testing.

## Simulator and screenshots

There is no documented reliable headless Zepp simulator workflow on Linux.

- The official simulator is a GUI download for Linux amd64/arm64. Source: <https://docs.zepp.com/docs/guides/tools/simulator/download/>
- Firmware is downloaded through the simulator GUI. Source: <https://docs.zepp.com/docs/guides/tools/simulator/>
- Developer Bridge requires GUI login/setup and interactive `zeus bridge`. Source: <https://docs.zepp.com/docs/guides/faq/developer-bridge-mode/>
- Zeus 1.10.3 has an interactive bridge screenshot command, but it requires a running online simulator/device and login; it is not a headless render API.

Therefore current verification stops at typecheck/tests, bundle inspection, successful Zeus/QJSC builds, and artifact existence. No simulator screenshots or physical-install proof exist yet.
