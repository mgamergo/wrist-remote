import { describe, expect, test } from "bun:test";
import { formatReply } from "./reply-view";

describe("formatReply", () => {
  test("formats replies and empty states", () => {
    expect(formatReply({ threadId: "t", state: "done", reply: { text: "answer" } })).toBe(
      "done:\nanswer"
    );
    expect(formatReply({ threadId: "t", state: "working", reply: null })).toBe(
      "working — no reply yet"
    );
  });
});
