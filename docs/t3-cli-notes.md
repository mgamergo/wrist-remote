# T3 CLI notes

## Verified read-only on this machine (2026-12-04)

- `t3 --version` prints `t3 v0.1.13`.
- `t3 thread list --help` documents:
  - `t3 thread list [flags]`
  - `--project <id-or-path>` (project id or a path inside the project)
  - `--json`
- `t3 thread show --help` documents:
  - `t3 thread show [flags] <thread>`
  - `--json`
  - `--messages <n>`
- `t3 thread send --help` documents:
  - `t3 thread send [flags] <thread> <message>`
  - message may be `-` to read stdin
  - `--json`
  - `--wait` exists, but the helper intentionally does not use it because the watch needs an acknowledgement of submission, not a wait for agent completion.

## Captured list/show shapes

During the original read-only verification:

- `t3 thread list --json --project <project>` returned a top-level array. Thread objects included at least `threadId`, `projectId`, `title`, `status`, `createdAt`, and `updatedAt`, plus additional metadata. Sanitized fixture: `apps/helper/src/capabilities/t3/__fixtures__/t3-thread-list.json`.
- `t3 thread show <id> --json --messages 5` returned a top-level object with `thread`, `messages`, and `error`. Messages were oldest-to-newest in the observed output and included `role`, `runId`, and `text`. Sanitized fixture: `apps/helper/src/capabilities/t3/__fixtures__/t3-thread-show.json`.
- Observed message objects had no timestamp. The current protocol v2 `t3.getReply` result therefore has **no** `reply.at` field; it contains only `reply.text` or `reply: null`. (This corrects an older research note that expected `reply.at: null`.)
- Installed runtime source indicated that `thread list` pages in batches of 100 and omits threads whose `relationshipToParent` is `subagent`. The helper inherits that CLI-visible set.

## Commands used by the helper

The helper executes fixed argv arrays without a shell:

```text
t3 thread list --project <t3Project> --json
t3 thread send <threadId> - --json
t3 thread show <threadId> --json --messages 20
```

`t3` is replaced by configured `t3Bin` if set. Prompt text goes only on stdin for send. Each command has a 10-second timeout.

## Send receipt: verified source inspection, not live execution

`t3 thread send ... --json` was **not** executed during implementation because that would mutate a real thread.

Instead, installed v0.1.13 runtime source was inspected. Its send result schema is shaped as:

```json
{
  "threadId": "...",
  "messageId": "...",
  "status": "...",
  "delivery": "started | queued | steered | restarted"
}
```

with optional fields such as `link`, `runId`, and `taskId`. The helper accepts a loose object containing at least:

- `threadId` equal to the requested thread id;
- non-empty string `messageId`;
- `delivery` exactly one of `started`, `queued`, `steered`, `restarted`.

Exit code 0 alone is not acknowledgement. Boolean/compatibility shapes such as `{ "queued": true }` are not acknowledgement. If the process starts but exits nonzero, or exit-0 output lacks a valid matching receipt, the helper returns `delivery_unknown` because the prompt may have been accepted.

## Error mapping used by the helper

- `ENOENT`/`EACCES` when spawning T3 → `t3_unavailable`; retry is safe because the CLI never ran.
- Thread outside the configured allowlist or absent from `thread list` → `not_found` before send.
- CLI failure/timeout/malformed output for list/show → `t3_unavailable`.
- Post-spawn send failure or malformed send receipt → `delivery_unknown`.
- Exact meanings of every T3 `status` string are not documented by `--help`; the helper passes `thread.status` through unchanged as `state`.
