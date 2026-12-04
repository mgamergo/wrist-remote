import { describe, expect, test } from "bun:test";
import { authorizeRequest, isBearerValid } from "./auth";

const token = "token-with-at-least-32-characters";

describe("bearer auth", () => {
  test("accepts only an exact bearer token", () => {
    expect(isBearerValid(`Bearer ${token}`, token)).toBe(true);
    expect(isBearerValid(`Bearer ${token}x`, token)).toBe(false);
    expect(isBearerValid(`bearer ${token}`, token)).toBe(false);
    expect(isBearerValid(null, token)).toBe(false);
    expect(isBearerValid("Bearer ", token)).toBe(false);
  });

  test("reads the authorization header from a Request", () => {
    const request = new Request("http://127.0.0.1/v1/rpc", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(authorizeRequest(request, token)).toBe(true);
  });
});
