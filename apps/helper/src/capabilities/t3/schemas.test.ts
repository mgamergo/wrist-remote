import { describe, expect, test } from "bun:test";
import threadList from "./__fixtures__/t3-thread-list.json";
import threadShow from "./__fixtures__/t3-thread-show.json";
import { t3CliSendReceiptSchema, t3CliShowSchema, t3CliThreadListSchema } from "./schemas";

describe("T3 CLI JSON schemas", () => {
  test("accepts the captured thread list and show shapes while allowing extra CLI metadata", () => {
    expect(t3CliThreadListSchema.safeParse(threadList).success).toBe(true);
    expect(t3CliShowSchema.safeParse(threadShow).success).toBe(true);
  });

  test("accepts only the real delivery receipt shape", () => {
    const valid = {
      threadId: "thread",
      messageId: "message",
      delivery: "queued",
      link: "https://example.invalid/thread",
      status: "queued",
    };
    expect(t3CliSendReceiptSchema.safeParse(valid).success).toBe(true);
    for (const invalid of [
      { ...valid, messageId: "" },
      { ...valid, delivery: "sent" },
      { queued: true },
    ]) {
      expect(t3CliSendReceiptSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
