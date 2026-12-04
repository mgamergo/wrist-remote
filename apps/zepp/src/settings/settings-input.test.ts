import { describe, expect, test } from "bun:test";
import { saveEditedToken } from "./settings-input";

describe("saveEditedToken", () => {
  test("writes short replacement tokens instead of keeping the old token", () => {
    const writes: Array<[string, string]> = [];

    saveEditedToken(
      {
        setItem: (key, value) => {
          writes.push([key, value]);
        },
      },
      "short"
    );

    expect(writes).toEqual([["token", "short"]]);
  });
});
