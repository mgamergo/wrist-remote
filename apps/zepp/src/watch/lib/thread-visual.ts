import type { DotTone } from "./asset-catalog";
import { isWorkingStatus } from "./reply-watch";

export function threadTone(status: string): DotTone {
  const normalized = status.toLowerCase();
  if (isWorkingStatus(normalized)) return "live";
  if (normalized === "error" || normalized === "failed" || normalized === "interrupted") {
    return "error";
  }
  if (normalized === "waiting" || normalized === "needs_input" || normalized === "approval") {
    return "waiting";
  }
  return "idle";
}

export function threadStatusLabel(status: string): string {
  return threadTone(status) === "live" ? "thinking" : status.toLowerCase();
}

/** Compact age such as "now", "4m", "3h" or "2d"; empty when the timestamp is unusable. */
export function relativeTime(iso: string | null, nowMs: number): string {
  if (iso === null) return "";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const minutes = Math.floor(Math.max(0, nowMs - then) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function threadSubtitle(status: string, updatedAt: string | null, nowMs: number): string {
  const age = relativeTime(updatedAt, nowMs);
  const label = threadStatusLabel(status);
  return age ? `${label} · ${age}` : label;
}

export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function formatClock(hours: number, minutes: number, twelveHour: boolean): string {
  const h = twelveHour ? hours % 12 || 12 : hours;
  return `${h}:${minutes < 10 ? "0" : ""}${minutes}`;
}

/** Collapses per-row item types into the contiguous ranges SCROLL_LIST expects. */
export function typeRanges(
  types: readonly number[]
): Array<{ start: number; end: number; type_id: number }> {
  const ranges: Array<{ start: number; end: number; type_id: number }> = [];
  types.forEach((type, index) => {
    const last = ranges[ranges.length - 1];
    if (last && last.type_id === type && last.end === index - 1) last.end = index;
    else ranges.push({ start: index, end: index, type_id: type });
  });
  return ranges;
}
