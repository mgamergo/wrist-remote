function sliceWithoutSplittingSurrogate(text: string, end: number): string {
  let safeEnd = end;
  const beforeCut = text.charCodeAt(safeEnd - 1);
  const afterCut = text.charCodeAt(safeEnd);
  if (beforeCut >= 0xd800 && beforeCut <= 0xdbff && afterCut >= 0xdc00 && afterCut <= 0xdfff) {
    safeEnd -= 1;
  }
  return text.slice(0, safeEnd);
}

export function truncate(text: string, maxLength = 120): string {
  if (maxLength <= 0) return "";
  if (text.length <= maxLength) return text;
  if (maxLength === 1) {
    const head = sliceWithoutSplittingSurrogate(text, 1);
    return head.length === 0 ? "…" : head;
  }
  return `${sliceWithoutSplittingSurrogate(text, maxLength - 1)}…`;
}

export function formatUptime(uptimeSec: number): string {
  const seconds = Number.isFinite(uptimeSec) ? Math.max(0, uptimeSec) : 0;
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}
