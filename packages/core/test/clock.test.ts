import { describe, expect, test } from "bun:test";
import { fixedClock, systemClock } from "#src/ports/clock.ts";

describe("systemClock", () => {
  test("returns the current instant", () => {
    const before = Date.now();
    const now = systemClock.now().epochMilliseconds;
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});

describe("fixedClock", () => {
  test("always returns the same instant, from a string", () => {
    const clock = fixedClock("2026-12-15T01:02:03Z");
    expect(clock.now().toString()).toBe("2026-12-15T01:02:03Z");
    expect(clock.now().equals(clock.now())).toBe(true);
  });

  test("accepts an Instant", () => {
    const at = Temporal.Instant.fromEpochMilliseconds(0);
    expect(fixedClock(at).now()).toBe(at);
  });

  test("rejects a time without an offset", () => {
    expect(() => fixedClock("2026-12-15T01:02:03")).toThrow(RangeError);
  });
});
