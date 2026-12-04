import { describe, expect, test } from "bun:test";
import { ERROR_CODES } from "@zpr/contract";
import { errorMessage, isDisplayableErrorCode } from "./messages";

describe("errorMessage", () => {
  test("has a short message for every protocol error code", () => {
    for (const code of ERROR_CODES) {
      expect(errorMessage(code)).not.toBe("Error");
      expect(errorMessage(code).length).toBeLessThanOrEqual(38);
    }
  });

  test("has messages for client-side operational failures", () => {
    expect(errorMessage("network")).toBe("No connection");
    expect(errorMessage("bad_response")).toBe("Bad response");
    expect(errorMessage("not_configured")).toBe("Set endpoint+token in Settings");
  });

  test("falls back for unknown codes and exposes a type guard", () => {
    expect(errorMessage("something_new")).toBe("Error");
    expect(isDisplayableErrorCode("timeout")).toBe(true);
    expect(isDisplayableErrorCode("something_new")).toBe(false);
  });
});
