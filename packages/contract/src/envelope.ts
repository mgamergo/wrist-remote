import * as z from "zod/mini";
import { errorCodeSchema } from "./errors";

export const PROTOCOL_VERSION = 2;

// Same URL-safe, bounded alphabet as the reviewed v1 client: easy to generate on
// constrained runtimes and safe to reuse as an idempotency key in storage.
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export const requestIdSchema = z.string().check(z.regex(REQUEST_ID_PATTERN));
export type RequestId = z.infer<typeof requestIdSchema>;

const operationNameSchema = z.string().check(z.minLength(1));
const argsObjectSchema = z.looseObject({});

export const rpcRequestEnvelopeSchema = z.strictObject({
  v: z.literal(PROTOCOL_VERSION),
  id: requestIdSchema,
  op: operationNameSchema,
  args: argsObjectSchema,
});
export type RpcRequestEnvelope = z.infer<typeof rpcRequestEnvelopeSchema>;

export const rpcSuccessEnvelopeSchema = z.strictObject({
  v: z.literal(PROTOCOL_VERSION),
  id: requestIdSchema,
  ok: z.literal(true),
  result: z.unknown(),
});
export type RpcSuccessEnvelope = z.infer<typeof rpcSuccessEnvelopeSchema>;

export const rpcErrorObjectSchema = z.strictObject({
  code: errorCodeSchema,
  message: z.string(),
});
export type RpcErrorObject = z.infer<typeof rpcErrorObjectSchema>;

export const rpcErrorEnvelopeSchema = z.strictObject({
  v: z.literal(PROTOCOL_VERSION),
  id: z.nullable(requestIdSchema),
  ok: z.literal(false),
  error: rpcErrorObjectSchema,
});
export type RpcErrorEnvelope = z.infer<typeof rpcErrorEnvelopeSchema>;

export const rpcResponseEnvelopeSchema = z.union([
  rpcSuccessEnvelopeSchema,
  rpcErrorEnvelopeSchema,
]);
export type RpcResponseEnvelope = z.infer<typeof rpcResponseEnvelopeSchema>;
