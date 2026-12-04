import { describe, expect, test } from "bun:test";
import { REQUEST_ID_PATTERN } from "@zpr/contract";
import { generateRequestId } from "./request-id";

describe("generateRequestId", () => {
  test("generates contract-valid 16-character ids", () => {
    const id = generateRequestId();

    expect(id).toHaveLength(16);
    expect(id).toMatch(REQUEST_ID_PATTERN);
  });

  test("generates unique ids", () => {
    const ids = new Set(Array.from({ length: 200 }, () => generateRequestId()));

    expect(ids.size).toBe(200);
  });

  test("fallback remains unique without WebCrypto even when Math.random repeats", () => {
    const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    const originalRandom = Math.random;
    Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
    Math.random = () => 0;

    try {
      const ids = new Set(Array.from({ length: 200 }, () => generateRequestId()));
      expect(ids.size).toBe(200);
      for (const id of ids) {
        expect(id).toMatch(REQUEST_ID_PATTERN);
      }
    } finally {
      Math.random = originalRandom;
      if (cryptoDescriptor) {
        Object.defineProperty(globalThis, "crypto", cryptoDescriptor);
      }
    }
  });
});
