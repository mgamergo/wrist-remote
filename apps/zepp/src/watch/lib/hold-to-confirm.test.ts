import { describe, expect, test } from "bun:test";
import type { HoldState } from "./hold-to-confirm";
import { HOLD_TO_LOCK_MS, holdProgress, stepHold } from "./hold-to-confirm";

describe("stepHold", () => {
  test("confirms only after the full hold", () => {
    let state: HoldState = { kind: "idle" };
    state = stepHold(state, { type: "press", at: 1000 });
    state = stepHold(state, { type: "tick", at: 1000 + HOLD_TO_LOCK_MS - 1 });
    expect(state.kind).toBe("holding");
    expect(holdProgress(state, 1000 + HOLD_TO_LOCK_MS / 2)).toBeCloseTo(0.5);
    state = stepHold(state, { type: "tick", at: 1000 + HOLD_TO_LOCK_MS });
    expect(state.kind).toBe("confirmed");
    expect(holdProgress(state, 0)).toBe(1);
  });

  test("releasing early cancels and resets progress", () => {
    let state: HoldState = stepHold({ kind: "idle" }, { type: "press", at: 0 });
    state = stepHold(state, { type: "release" });
    expect(state.kind).toBe("idle");
    expect(holdProgress(state, 10_000)).toBe(0);
  });

  test("a confirmed hold ignores further presses and releases", () => {
    const confirmed: HoldState = { kind: "confirmed" };
    expect(stepHold(confirmed, { type: "press", at: 5 })).toBe(confirmed);
    expect(stepHold(confirmed, { type: "release" })).toBe(confirmed);
  });

  test("a second press while holding keeps the original start", () => {
    const holding: HoldState = { kind: "holding", since: 100 };
    expect(stepHold(holding, { type: "press", at: 900 })).toBe(holding);
  });
});
