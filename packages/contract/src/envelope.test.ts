import { describe, expect, test } from "bun:test";
import {
  PROTOCOL_VERSION,
  REQUEST_ID_PATTERN,
  type RpcErrorEnvelope,
  type RpcRequestEnvelope,
  type RpcSuccessEnvelope,
  rpcErrorEnvelopeSchema,
  rpcRequestEnvelopeSchema,
  rpcResponseEnvelopeSchema,
  rpcSuccessEnvelopeSchema,
} from "./envelope";

const validRequest: RpcRequestEnvelope = {
  v: PROTOCOL_VERSION,
  id: "abc123_-XYZ",
  op: "system.status",
  args: {},
};

describe("request envelope", () => {
  test("accepts a valid v2 request", () => {
    expect(rpcRequestEnvelopeSchema.parse(validRequest)).toEqual(validRequest);
    expect(validRequest.id).toMatch(REQUEST_ID_PATTERN);
  });

  test("rejects the wrong version, malformed ids, non-object args, and unknown keys", () => {
    const invalid: unknown[] = [
      { ...validRequest, v: 1 },
      { ...validRequest, id: "" },
      { ...validRequest, id: "has spaces" },
      { ...validRequest, id: "x".repeat(65) },
      { ...validRequest, op: "" },
      { ...validRequest, args: [] },
      { ...validRequest, args: null },
      { ...validRequest, extra: true },
    ];

    for (const value of invalid) {
      expect(rpcRequestEnvelopeSchema.safeParse(value).success).toBe(false);
    }
  });

  test("keeps unknown operation names structurally valid so helpers can return unknown_op", () => {
    expect(rpcRequestEnvelopeSchema.safeParse({ ...validRequest, op: "future.op" }).success).toBe(
      true
    );
  });
});

describe("response envelopes", () => {
  const success: RpcSuccessEnvelope = {
    v: PROTOCOL_VERSION,
    id: validRequest.id,
    ok: true,
    result: { locked: true },
  };
  const failure: RpcErrorEnvelope = {
    v: PROTOCOL_VERSION,
    id: validRequest.id,
    ok: false,
    error: { code: "timeout", message: "timed out" },
  };

  test("accepts valid success and error envelopes", () => {
    expect(rpcSuccessEnvelopeSchema.parse(success)).toEqual(success);
    expect(rpcErrorEnvelopeSchema.parse(failure)).toEqual(failure);
    expect(rpcErrorEnvelopeSchema.parse({ ...failure, id: null })).toEqual({
      ...failure,
      id: null,
    });
    expect(rpcResponseEnvelopeSchema.parse(success)).toEqual(success);
    expect(rpcResponseEnvelopeSchema.parse(failure)).toEqual(failure);
  });

  test("rejects malformed envelopes, unknown keys, and unknown error codes", () => {
    const invalid: unknown[] = [
      { ...success, v: 1 },
      { ...success, id: "not valid" },
      { ...success, id: null },
      { ...success, extra: true },
      { ...failure, extra: true },
      { ...failure, error: { code: "bad_response", message: "client-side only" } },
      { ...failure, error: { code: "timeout", message: "x", extra: true } },
      { ...failure, error: { code: "timeout" } },
      { v: PROTOCOL_VERSION, id: validRequest.id, ok: true },
    ];

    for (const value of invalid) {
      expect(rpcResponseEnvelopeSchema.safeParse(value).success).toBe(false);
    }
  });
});
