# Architecture

Wrist Remote is a small layered system, not a cloud app:

```mermaid
flowchart LR
  watch["apps/zepp watch\nZML client, zod-free"]
  side["apps/zepp Side Service\nsettings + HTTPS transport"]
  core["packages/client-core\nTransport + RpcClient"]
  contract["packages/contract\nprotocol v2 schemas"]
  helper["apps/helper\nHTTP + idempotency + capabilities"]
  cli["apps/cli\nreference client"]
  external["Linux session / T3 CLI / SQLite"]

  watch -->|"type-only contract imports"| contract
  watch --> side
  side --> core
  cli --> core
  core --> contract
  helper --> contract
  helper --> external
```

## Layers and dependency rules

1. **`packages/contract`** is the bottom layer. It owns protocol constants, envelopes, error codes, operation names, zod/mini schemas, inferred types, and the JSON Schema emitter. It has no dependency on any app or client package.
2. **`packages/client-core`** depends only on the contract. It defines the narrow `Transport` interface, typed `RpcClient`, HTTP transport, request-id generation, display messages, and formatting utilities. It does not know about Zepp, T3, Linux, or the helper implementation.
3. **Apps depend downward only** (`contract` ← `client-core` ← apps). Apps do not depend on one another. Shared logic should move down into a package rather than be copied between apps.
4. **`apps/helper`** adapts the contract to local capabilities. HTTP, auth and idempotency (`http/`, `rpc/`) know nothing about the OS or T3. Features live in `capabilities/`, each behind an interface:
   - `system/index.ts` defines `SystemCapability` (`status`, `lockScreen`, `doctor`) and picks an implementation by `process.platform`. `system/linux/` is the only one today; any other host fails fast with a clear message.
   - `t3/index.ts` defines `T3Capability` (`listThreads`, `sendPrompt`, `getReply`, `doctor`). `t3/cli.ts` drives the T3 CLI; `disabledT3Capability` is used when `t3Project` is unset.
   - `capabilities/index.ts` is the only composition root. It builds capabilities from config and maps every protocol operation to one, so a new operation fails to compile until it is wired.
   - External commands go through the injected `CommandRunner`, so `loginctl`, `/proc`, `/sys` and the T3 CLI are replaceable in tests.
5. **`apps/cli`** is the reference client: create a transport, call `RpcClient`, format results. New client platforms should look like it.
6. **`apps/zepp` is split deliberately**:
   - watch pages use ZML and call the Side Service through a tiny `Transport` adapter;
   - the phone Side Service reads endpoint/token settings, uses zod-backed contract validation, and forwards HTTPS;
   - the Settings App only edits phone settings storage.

## Why the watch bundles are zod-free

The watch imports only leaf runtime modules from client-core (`format`, `messages`, `request-id`, `transport`) plus **type-only** contract definitions. TypeScript erases those type imports, so zod is not bundled into watch pages. `watch-rpc.ts` manually checks the small response envelope and trusts the Side Service/helper result validation.

Reasons:

- Zepp watch storage/CPU are constrained. In the toolchain spike, zod/mini added about 36 KB before Zeus/QJSC and full zod added about 170 KB.
- Full zod contains a dynamic-code/JIT probe. It has a fallback and worked in a local QuickJS probe, but avoiding it on firmware is simpler and safer.
- The phone Side Service and helper already validate strictly; duplicating full validation on the watch adds cost without improving the trust boundary.

The build script enforces this design by scanning every generated watch bundle for zod markers. The phone Side Service is less constrained and does include the zod-backed contract path.

## Request lifecycle: `t3.sendPrompt`

```mermaid
sequenceDiagram
  participant W as Watch/CLI client
  participant H as zpr-helper HTTP
  participant S as SQLite idempotency store
  participant T as T3 CLI

  W->>H: POST /v1/rpc {v:2,id,op:"t3.sendPrompt",args}
  H->>H: auth, body cap, strict envelope/args
  H->>S: lookup outcome by id
  alt stored outcome exists
    S-->>H: success or delivery_unknown
    H-->>W: replay stored outcome (no T3 invocation)
  else no outcome
    H->>S: insert claim(id,argsDigest)
    alt claim already exists
      H-->>W: delivery_unknown (or join in-memory in-flight send)
    else new claim
      H->>T: thread send <threadId> - --json (prompt on stdin)
      alt matching receipt
        T-->>H: {threadId,messageId,delivery}
        H->>S: complete claim with success outcome
        H-->>W: {delivered:true,messageId}
      else post-spawn failure or invalid receipt
        H->>S: complete claim with delivery_unknown
        H-->>W: delivery_unknown
      else spawn failure or thread missing
        H->>S: clear claim
        H-->>W: t3_unavailable/not_found
      end
    end
  end
```

Important details:

- `argsDigest` is SHA-256 of canonical `{threadId,text}` JSON. Same id with different arguments is rejected as `invalid_args`.
- Concurrent duplicates are joined in memory. Completed outcomes are durable in SQLite indefinitely.
- Claims are intentionally durable and are never pruned. An unresolved claim means acceptance cannot be ruled out, so it is replayed as `delivery_unknown` rather than retried blindly.
- Outcome rows are tiny (usually a few hundred bytes). Even at a conservative 1 KiB per row, 10 sends every day for 10 years is about 36,500 rows and under 40 MiB, so indefinite retention is preferable to losing duplicate protection.
- The outer operation timeout is 12 seconds. If it fires after submission may have happened, the helper stores `delivery_unknown` even if the T3 CLI later confirms; this favors duplicate avoidance over optimistic acknowledgement.
- The Side Service uses a 20-second fetch timeout, so normally the helper's 12-second answer arrives first.
- A valid receipt requires the requested `threadId`, a non-empty `messageId`, and `delivery` in `started|queued|steered|restarted`. Exit code 0 alone is not acknowledgement.

## Key decisions and tradeoffs

### Bun workspaces and Bun compilation

**Decision:** use Bun for package management, tests, TypeScript execution, `bun:sqlite`, and single-file helper/CLI binaries.

**Why:** one fast toolchain fits the workspace, tests, bundling, compiled binaries, and embedded SQLite.

**Tradeoff:** `bun:sqlite`, `Bun.spawn`, and `Bun.serve` are Bun-specific. The helper is not portable to Node without adapters. The Zepp build still needs Node because Zeus CLI's executable uses `#!/usr/bin/env node`.

### zod/mini contract schemas

**Decision:** use zod/mini for strict runtime schemas in the contract, helper, CLI, and Side Service.

**Why:** schemas and inferred types share one source, strict objects fail closed, and zod can emit JSON Schema (`bun run schema`).

**Tradeoff:** zod is expensive for the watch, so the watch performs only manual envelope checks and relies on phone/helper validation. zod/mini reduces but does not eliminate bundle cost.

### SQLite idempotency

**Decision:** store send claims/outcomes in a local SQLite file.

**Why:** survives helper restarts and crashes, needs no external service, and is enough for one user/one helper.

**Tradeoff:** this is not distributed exactly-once semantics. Moving the database or running multiple helpers against separate databases weakens duplicate protection. Unresolved claims are conservative and may require a new logical prompt after the user checks T3. Indefinite retention means the database grows monotonically, but the estimate above keeps that growth trivial for this single-user helper.

### Zeus staging pipeline

**Decision:** keep Zepp TypeScript in `apps/zepp/src`, bundle each entry with Bun into gitignored `.zeus/`, copy `app.json`/assets there, then run Zeus.

**Why:** Zeus/zpm does not compile TypeScript entry points directly. Bun resolves workspace dependencies and leaves `@zos/*` imports external; Zeus still performs Rollup/ES2015 transformation and QJSC packaging.

**Tradeoff:** an extra generated directory and target mapping (`round`/`square` keys to concrete Zeus device names). Zeus can print errors while exiting 0, so the build asserts that `dist/*.zab` exists.

### No cloud backend, Next.js, Convex, or Clerk

**Decision:** do not introduce a hosted backend or auth service.

**Why:** the product is a single-user remote control path over an already-private Tailscale tailnet. A loopback helper plus bearer token has a smaller attack surface, fewer moving parts, no account system, and no cloud data path for prompts/replies.

**Tradeoff:** no multi-user permissions, cloud audit history, web dashboard, or access outside Tailscale. Those are deliberate non-goals, not omissions to paper over.

### Infisical-compatible `ZPR_TOKEN`

**Decision:** support `ZPR_TOKEN` as an override for both helper and CLI while retaining a mode-0600 token file default.

**Why:** Infisical and similar secret managers commonly inject environment variables; no custom integration is needed.

**Tradeoff:** environment variables can be visible to sufficiently privileged local processes/users and are awkward for long-running user services. The file default remains the least surprising local setup.

### T3 CLI adapter

**Decision:** integrate with T3 through its CLI using fixed argv and JSON output.

**Why:** it uses the supported local T3 installation without embedding credentials or automating the UI.

**Tradeoff:** CLI JSON is an external compatibility surface. The helper intentionally fails closed (`t3_unavailable` or `delivery_unknown`) when output does not match the verified shape.
