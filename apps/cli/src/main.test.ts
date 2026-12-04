import { expect, test } from "bun:test";

test("CLI entry module imports without running as main", async () => {
  await expect(import("./main")).resolves.toBeObject();
});
