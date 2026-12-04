import { Database } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";
import type { T3SendPromptResult } from "@zpr/contract";

export type StoredSendOutcome =
  | { kind: "success"; result: T3SendPromptResult }
  | { kind: "error"; code: "delivery_unknown"; message: string };

export type StoredSendRecord = {
  argsDigest: string;
  outcome: StoredSendOutcome;
};

export type SendClaim = {
  argsDigest: string;
  at: number;
};

export type ClaimResult = { status: "claimed" } | { status: "existing"; claim: SendClaim };

export interface IdempotencyStore {
  get(id: string, now?: number): StoredSendRecord | null;
  claim(id: string, argsDigest: string, now?: number): ClaimResult;
  completeClaim(id: string, argsDigest: string, outcome: StoredSendOutcome, now?: number): void;
  clearClaim(id: string, argsDigest: string): void;
  prune(now?: number): void;
  close(): void;
}

export const IDEMPOTENCY_TTL_MS = 30 * 24 * 60 * 60 * 1000;

type OutcomeRow = {
  kind: string;
  result_json: string | null;
  message: string | null;
  args_digest: string;
  at: number;
};

type ClaimRow = {
  args_digest: string;
  at: number;
};

function decodeOutcomeRow(row: OutcomeRow | undefined): StoredSendRecord | null {
  if (!row) return null;
  if (row.kind === "success" && row.result_json !== null) {
    return {
      argsDigest: row.args_digest,
      outcome: { kind: "success", result: JSON.parse(row.result_json) as T3SendPromptResult },
    };
  }
  if (row.kind === "error" && row.message !== null) {
    return {
      argsDigest: row.args_digest,
      outcome: { kind: "error", code: "delivery_unknown", message: row.message },
    };
  }
  return null;
}

function isExpired(at: number, now: number, ttlMs: number): boolean {
  return now - at >= ttlMs;
}

export class MemoryIdempotencyStore implements IdempotencyStore {
  private readonly outcomes = new Map<string, { at: number; record: StoredSendRecord }>();
  private readonly claims = new Map<string, SendClaim>();

  constructor(private readonly ttlMs = IDEMPOTENCY_TTL_MS) {}

  get(id: string, now = Date.now()): StoredSendRecord | null {
    const entry = this.outcomes.get(id);
    if (!entry) return null;
    if (isExpired(entry.at, now, this.ttlMs)) {
      this.outcomes.delete(id);
      return null;
    }
    return entry.record;
  }

  claim(id: string, argsDigest: string, now = Date.now()): ClaimResult {
    this.prune(now);
    const existing = this.claims.get(id);
    if (existing) return { status: "existing", claim: existing };
    this.claims.set(id, { argsDigest, at: now });
    return { status: "claimed" };
  }

  completeClaim(
    id: string,
    argsDigest: string,
    outcome: StoredSendOutcome,
    now = Date.now()
  ): void {
    this.prune(now);
    this.outcomes.set(id, { at: now, record: { argsDigest, outcome } });
    this.clearClaim(id, argsDigest);
  }

  clearClaim(id: string, argsDigest: string): void {
    const existing = this.claims.get(id);
    if (existing?.argsDigest === argsDigest) this.claims.delete(id);
  }

  prune(now = Date.now()): void {
    for (const [id, entry] of this.outcomes) {
      if (isExpired(entry.at, now, this.ttlMs)) this.outcomes.delete(id);
    }
  }

  close(): void {}
}

export class SqliteIdempotencyStore implements IdempotencyStore {
  private readonly database: Database;

  constructor(
    filename: string,
    private readonly ttlMs = IDEMPOTENCY_TTL_MS
  ) {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    this.database = new Database(filename, { create: true });
    this.database.run(`
      CREATE TABLE IF NOT EXISTS send_outcomes (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        result_json TEXT,
        message TEXT,
        args_digest TEXT NOT NULL,
        at INTEGER NOT NULL
      )
    `);
    this.database.run(`
      CREATE TABLE IF NOT EXISTS send_claims (
        id TEXT PRIMARY KEY,
        args_digest TEXT NOT NULL,
        at INTEGER NOT NULL
      )
    `);
    this.prune();
  }

  get(id: string, now = Date.now()): StoredSendRecord | null {
    this.prune(now);
    const row = this.database
      .query("SELECT kind, result_json, message, args_digest, at FROM send_outcomes WHERE id = ?")
      .get(id) as OutcomeRow | undefined;
    try {
      return decodeOutcomeRow(row);
    } catch {
      this.database.run("DELETE FROM send_outcomes WHERE id = ?", [id]);
      return null;
    }
  }

  claim(id: string, argsDigest: string, now = Date.now()): ClaimResult {
    this.prune(now);
    const inserted = this.database.run(
      "INSERT OR IGNORE INTO send_claims (id, args_digest, at) VALUES (?, ?, ?)",
      [id, argsDigest, now]
    );
    if (inserted.changes === 1) return { status: "claimed" };
    const row = this.database
      .query("SELECT args_digest, at FROM send_claims WHERE id = ?")
      .get(id) as ClaimRow | undefined;
    if (!row) {
      throw new Error("could not claim send request id");
    }
    return { status: "existing", claim: { argsDigest: row.args_digest, at: row.at } };
  }

  completeClaim(
    id: string,
    argsDigest: string,
    outcome: StoredSendOutcome,
    now = Date.now()
  ): void {
    this.prune(now);
    this.database.run("BEGIN");
    try {
      this.database.run(
        `INSERT OR REPLACE INTO send_outcomes (id, kind, result_json, message, args_digest, at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          id,
          outcome.kind,
          outcome.kind === "success" ? JSON.stringify(outcome.result) : null,
          outcome.kind === "error" ? outcome.message : null,
          argsDigest,
          now,
        ]
      );
      this.database.run("DELETE FROM send_claims WHERE id = ? AND args_digest = ?", [
        id,
        argsDigest,
      ]);
      this.database.run("COMMIT");
    } catch (error) {
      this.database.run("ROLLBACK");
      throw error;
    }
  }

  clearClaim(id: string, argsDigest: string): void {
    this.database.run("DELETE FROM send_claims WHERE id = ? AND args_digest = ?", [id, argsDigest]);
  }

  prune(now = Date.now()): void {
    this.database.run("DELETE FROM send_outcomes WHERE ? - at >= ?", [now, this.ttlMs]);
  }

  close(): void {
    this.database.close();
  }
}
