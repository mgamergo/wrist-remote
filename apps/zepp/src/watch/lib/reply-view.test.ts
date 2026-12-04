import { describe, expect, test } from "bun:test";
import { replyBody } from "./reply-view";

describe("replyBody", () => {
  test("shows the trimmed reply text", () => {
    expect(replyBody("  answer \n", "idle")).toBe("answer");
  });

  test("explains a missing or blank reply with the thread state", () => {
    expect(replyBody(null, "running")).toBe("No reply text yet (running).");
    expect(replyBody("   ", "")).toBe("No reply text yet (unknown).");
  });

  test("marks the reply as the previous one while the thread is still working", () => {
    expect(replyBody("old answer", "running")).toBe(
      "Still running. Latest reply so far:\n\nold answer"
    );
  });

  test("caps very long replies", () => {
    expect(replyBody("x".repeat(2000), "idle").length).toBe(1500);
  });
});
