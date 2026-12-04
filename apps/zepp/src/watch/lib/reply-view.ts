import type { T3GetReplyResult } from "@zpr/contract/operations/t3-get-reply";

export function formatReply(result: T3GetReplyResult): string {
  if (result.reply) return `${result.state}:\n${result.reply.text}`;
  return `${result.state || "working"} — no reply yet`;
}
