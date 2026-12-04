import { describe, expect, test } from "bun:test";
import { ERROR_CODES, ERROR_HTTP_STATUS, errorCodeSchema } from "./errors";

describe("error codes", () => {
  test("contains exactly the protocol v2 codes", () => {
    expect(ERROR_CODES).toEqual([
      "unauthorized",
      "bad_request",
      "invalid_args",
      "unknown_op",
      "too_large",
      "not_found",
      "action_failed",
      "t3_unavailable",
      "delivery_unknown",
      "timeout",
      "network",
      "not_configured",
      "internal",
    ]);
  });

  test("maps every code to the specified HTTP status", () => {
    expect(ERROR_HTTP_STATUS).toEqual({
      unauthorized: 401,
      bad_request: 400,
      invalid_args: 400,
      unknown_op: 400,
      too_large: 413,
      not_found: 404,
      action_failed: 502,
      t3_unavailable: 502,
      delivery_unknown: 502,
      timeout: 504,
      network: 502,
      not_configured: 503,
      internal: 500,
    });
    expect(Object.keys(ERROR_HTTP_STATUS).sort()).toEqual([...ERROR_CODES].sort());
  });

  test("validates only protocol error codes", () => {
    for (const code of ERROR_CODES) {
      expect(errorCodeSchema.safeParse(code).success).toBe(true);
    }
    expect(errorCodeSchema.safeParse("bad_response").success).toBe(false);
  });
});
