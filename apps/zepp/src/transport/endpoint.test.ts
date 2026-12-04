import { describe, expect, test } from "bun:test";
import { isValidHelperEndpoint, normalizeEndpoint } from "./endpoint";

describe("normalizeEndpoint", () => {
  test("accepts https tailnet endpoints and strips trailing slashes", () => {
    expect(normalizeEndpoint(" https://host.tailnet.ts.net/ ")).toBe("https://host.tailnet.ts.net");
    expect(normalizeEndpoint("https://host.tailnet.ts.net:8443/base")).toBe(
      "https://host.tailnet.ts.net:8443/base"
    );
  });

  test("rejects non-https and malformed endpoints", () => {
    for (const endpoint of [
      "",
      "http://host.tailnet.ts.net",
      "ftp://host",
      "https://",
      "https://host:0",
      "https://host:65536",
      "https://host/white space",
    ]) {
      expect(isValidHelperEndpoint(endpoint)).toBe(false);
    }
  });
});
