import { describe, expect, test } from "bun:test";
import { shouldTryVoiceInput } from "./voice-input";

describe("shouldTryVoiceInput", () => {
  test("uses the API_LEVEL 4.2 availability check when present", () => {
    expect(shouldTryVoiceInput(() => true)).toBe(true);
    expect(shouldTryVoiceInput(() => false)).toBe(false);
  });

  test("keeps the legacy voice attempt when the check is absent or throws", () => {
    expect(shouldTryVoiceInput()).toBe(true);
    expect(
      shouldTryVoiceInput(() => {
        throw new Error("unsupported api");
      })
    ).toBe(true);
  });
});
