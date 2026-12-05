# Security policy

Wrist Remote can lock your PC's screen and send prompts to coding agents that can run commands, so security reports matter here.

## Reporting a vulnerability

Please report vulnerabilities privately through [GitHub's private vulnerability reporting](https://github.com/mgamergo/wrist-remote/security/advisories/new), not in a public issue. Include the affected component (helper, CLI, Zepp app or phone Side Service), the version or commit, and steps to reproduce.

You'll get an acknowledgement within a week. Fixes go out on `main`; there are no maintained release branches yet.

## Scope

In scope:

- Reaching the helper without the bearer token, or from outside loopback and the tailnet.
- Bypassing `t3ThreadAllowlist`, the request body cap, or the strict schemas.
- Command or argument injection into `loginctl`, the T3 CLI or any other spawned process.
- Tokens, prompts or replies leaking into logs, the watch, or anywhere else they shouldn't be.
- A prompt being delivered twice despite reusing the same request id.

Out of scope, because the design assumes them (see the README's Security section):

- Anyone who holds the bearer token can do everything the watch can. It's a single-user design.
- Attackers who already have local access as your user, or control your tailnet or Tailscale account.
- The agent itself doing something harmful with a prompt you sent.
