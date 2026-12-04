import { truncate } from "@zpr/client-core/format";

export function replyBody(reply: string | null, state: string): string {
  if (reply !== null && reply.trim().length > 0) return truncate(reply.trim(), 1500);
  return `No reply text yet (${state || "unknown"}).`;
}
