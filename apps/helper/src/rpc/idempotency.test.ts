import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryIdempotencyStore, SqliteIdempotencyStore } from "./idempotency";

const digest = "a".repeat(64);
const result = { threadId: "thread", delivered: true as const, messageId: "message" };

describe("MemoryIdempotencyStore", () => {
  test("retains completed send outcomes for 30 days by default", () => {
    const store = new MemoryIdempotencyStore();
    store.completeClaim("id", digest, { kind: "success", result }, 0);

    expect(store.get("id", 10 * 60 * 1000 + 1)).toEqual({
      argsDigest: digest,
      outcome: { kind: "success", result },
    });
    expect(store.get("id", 30 * 24 * 60 * 60 * 1000 - 1)).not.toBeNull();
    expect(store.get("id", 30 * 24 * 60 * 60 * 1000)).toBeNull();
  });

  test("stores outcomes until the TTL and prunes expired entries", () => {
    const store = new MemoryIdempotencyStore(100);
    store.completeClaim("id", digest, { kind: "success", result }, 1000);
    expect(store.get("id", 1099)).toEqual({
      argsDigest: digest,
      outcome: { kind: "success", result },
    });
    expect(store.get("id", 1100)).toBeNull();
  });

  test("unresolved claims are not expired by outcome pruning", () => {
    const store = new MemoryIdempotencyStore(100);
    expect(store.claim("id", digest, 1000)).toEqual({ status: "claimed" });
    store.prune(5000);
    const claim = store.claim("id", digest, 5000);
    expect(claim.status).toBe("existing");
    if (claim.status === "existing") expect(claim.claim.at).toBe(1000);
  });

  test("claims an id once and clears only a matching claim", () => {
    const store = new MemoryIdempotencyStore();
    expect(store.claim("id", digest, 1000)).toEqual({ status: "claimed" });
    expect(store.claim("id", digest, 1001)).toEqual({
      status: "existing",
      claim: { argsDigest: digest, at: 1000 },
    });

    store.clearClaim("id", "b".repeat(64));
    expect(store.claim("id", digest, 1002)).toEqual({
      status: "existing",
      claim: { argsDigest: digest, at: 1000 },
    });
    store.clearClaim("id", digest);
    expect(store.claim("id", digest, 1003)).toEqual({ status: "claimed" });
  });
});

describe("SqliteIdempotencyStore", () => {
  test("persists success and delivery_unknown outcomes across restarts", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zpr-sqlite-test-"));
    const filename = path.join(dir, "nested", "store.sqlite");
    const base = Date.now();
    const first = new SqliteIdempotencyStore(filename, 1000);
    first.completeClaim("success-id", digest, { kind: "success", result }, base);
    first.completeClaim(
      "unknown-id",
      digest,
      { kind: "error", code: "delivery_unknown", message: "Delivery unknown" },
      base
    );
    first.close();

    const second = new SqliteIdempotencyStore(filename, 1000);
    expect(second.get("success-id", base + 500)).toEqual({
      argsDigest: digest,
      outcome: { kind: "success", result },
    });
    expect(second.get("unknown-id", base + 500)).toEqual({
      argsDigest: digest,
      outcome: {
        kind: "error",
        code: "delivery_unknown",
        message: "Delivery unknown",
      },
    });
    expect(second.get("success-id", base + 1000)).toBeNull();
    second.close();
  });

  test("does not prune an unresolved claim after the outcome TTL", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zpr-sqlite-test-"));
    const filename = path.join(dir, "store.sqlite");
    const base = Date.now();
    const store = new SqliteIdempotencyStore(filename, 1000);
    expect(store.claim("claimed-id", digest, base)).toEqual({ status: "claimed" });
    store.prune(base + 60_000);
    const claim = store.claim("claimed-id", digest, base + 60_001);
    expect(claim.status).toBe("existing");
    store.close();
  });

  test("persists an unresolved claim across restarts", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zpr-sqlite-test-"));
    const filename = path.join(dir, "store.sqlite");
    const base = Date.now();
    const first = new SqliteIdempotencyStore(filename, 1000);
    expect(first.claim("claimed-id", digest, base)).toEqual({ status: "claimed" });
    first.close();

    const second = new SqliteIdempotencyStore(filename, 1000);
    const claim = second.claim("claimed-id", digest, base + 1);
    expect(claim.status).toBe("existing");
    if (claim.status === "existing") expect(claim.claim.argsDigest).toBe(digest);
    second.close();
  });
});
