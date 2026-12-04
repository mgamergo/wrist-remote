import type { ErrorCode } from "@zpr/contract/errors";

export type ClientErrorCode = "network" | "not_configured" | "bad_response";
export type DisplayableErrorCode = ErrorCode | ClientErrorCode;

const ERROR_MESSAGES = {
  unauthorized: "Bad token — check Settings",
  bad_request: "Bad request",
  invalid_args: "Bad request",
  unknown_op: "Bad request",
  too_large: "Too large",
  not_found: "Not found",
  action_failed: "Action failed",
  t3_unavailable: "T3 unavailable",
  delivery_unknown: "Delivery unknown",
  timeout: "Timed out",
  internal: "Server error",
  network: "No connection",
  not_configured: "Set endpoint+token in Settings",
  bad_response: "Bad response",
} as const satisfies Record<DisplayableErrorCode, string>;

export function isDisplayableErrorCode(code: string): code is DisplayableErrorCode {
  return Object.keys(ERROR_MESSAGES).indexOf(code) >= 0;
}

export function errorMessage(code: string): string {
  return isDisplayableErrorCode(code) ? ERROR_MESSAGES[code] : "Error";
}
