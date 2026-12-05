import type { ErrorCode } from "@zpr/contract";

/** An error whose code and message are safe to return to clients. */
export class HelperError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "HelperError";
    this.code = code;
  }
}

export function helperError(code: ErrorCode, message: string): HelperError {
  return new HelperError(code, message);
}

/** Anything that is not a HelperError is hidden behind a generic `internal` error. */
export function asHelperError(error: unknown): HelperError {
  if (error instanceof HelperError) return error;
  return helperError("internal", "internal error");
}
