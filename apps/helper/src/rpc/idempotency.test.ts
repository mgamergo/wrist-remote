import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryIdempotencyStore, SqliteIdempotencyStore } from "./idempotency";

const digest = "a".repeat(64);
const result = { threadId: "thread", delivered: true as const, messageId: "message" };

describe("MemoryIdempotencyStore", () => {
  test("retains completed send outcomes indefinitely", () => {
    const store = new MemoryIdempotencyStore();
    store.completeClaim("id", digest, { kind: "success", result }, 0);

    expect(store.get("id")).toEqual({
      argsDigest: digest,
      outcome: { kind: "success", result },
    });
  });

  test("unresolved claims do not expire", () => {
    const store = new MemoryIdempotencyStore();
    expect(store.claim("id", digest, 1000)).toEqual({ status: "claimed" });

    const claim = store.claim("id", digest, Number.MAX_SAFE_INTEGER);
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
  test("persists success and delivery_unknown outcomes indefinitely across restarts", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zpr-sqlite-test-"));
    const filename = path.join(dir, "nested", "store.sqlite");
    const first = new SqliteIdempotencyStore(filename);
    first.completeClaim("success-id", digest, { kind: "success", result }, 0);
    first.completeClaim(
      "unknown-id",
      digest,
      { kind: "error", code: "delivery_unknown", message: "Delivery unknown" },
      0
    );
    first.close();

    const second = new SqliteIdempotencyStore(filename);
    expect(second.get("success-id")).toEqual({
      argsDigest: digest,
      outcome: { kind: "success", result },
    });
    expect(second.get("unknown-id")).toEqual({
      argsDigest: digest,
      outcome: {
        kind: "error",
        code: "delivery_unknown",
        message: "Delivery unknown",
      },
    });
    second.close();
  });

  test("persists an unresolved claim across restarts", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zpr-sqlite-test-"));
    const filename = path.join(dir, "store.sqlite");
    const base = Date.now();
    const first = new SqliteIdempotencyStore(filename);
    expect(first.claim("claimed-id", digest, base)).toEqual({ status: "claimed" });
    first.close();

    const second = new SqliteIdempotencyStore(filename);
    const claim = second.claim("claimed-id", digest, base + 1);
    expect(claim.status).toBe("existing");
    if (claim.status === "existing") expect(claim.claim.argsDigest).toBe(digest);
    second.close();
  });
});
