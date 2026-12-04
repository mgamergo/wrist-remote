const HTTPS_ENDPOINT_PATTERN = /^https:\/\/[A-Za-z0-9.-]+(?::[0-9]{1,5})?(?:\/[^\s]*)?$/;

export function normalizeEndpoint(endpoint: string): string | null {
  const trimmed = endpoint.trim().replace(/\/+$/, "");
  if (!HTTPS_ENDPOINT_PATTERN.test(trimmed)) return null;
  const hostWithPort = trimmed.slice("https://".length).split("/")[0] ?? "";
  const portText = hostWithPort.includes(":") ? hostWithPort.split(":").pop() : undefined;
  if (portText !== undefined) {
    const port = Number(portText);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  }
  return trimmed;
}

export function isValidHelperEndpoint(endpoint: string): boolean {
  return normalizeEndpoint(endpoint) !== null;
}
