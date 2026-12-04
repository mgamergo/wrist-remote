import crypto from "node:crypto";

function digest(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

export function isBearerValid(header: string | null, expectedToken: string): boolean {
  const presented =
    typeof header === "string" && header.startsWith("Bearer ")
      ? header.slice("Bearer ".length)
      : "";
  return crypto.timingSafeEqual(digest(presented), digest(expectedToken));
}

export function authorizeRequest(request: Request, expectedToken: string): boolean {
  return isBearerValid(request.headers.get("authorization"), expectedToken);
}
