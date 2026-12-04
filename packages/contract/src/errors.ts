import * as z from "zod/mini";

export const ERROR_CODES = [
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
  // Relay/client-side operational codes; helper HTTP does not emit them.
  "network",
  "not_configured",
  "internal",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const errorCodeSchema = z.enum(ERROR_CODES);

export const ERROR_HTTP_STATUS = {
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
  // Fallback HTTP mappings for the relay/client-side codes above.
  network: 502,
  not_configured: 503,
  internal: 500,
} as const satisfies Record<ErrorCode, number>;
