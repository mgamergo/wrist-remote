import { truncate } from "@zpr/client-core/format";
import { isWorkingStatus } from "./reply-watch";

export function replyBody(reply: string | null, state: string): string {
  const text = reply === null ? "" : reply.trim();
  if (text.length === 0) return `No reply text yet (${state || "unknown"}).`;
  const body = truncate(text, 1500);
  // While T3 is still working, the latest reply may be the answer to an earlier prompt.
  return isWorkingStatus(state) ? `Still ${state}. Latest reply so far:\n\n${body}` : body;
}
