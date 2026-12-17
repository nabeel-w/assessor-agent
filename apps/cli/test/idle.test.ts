import { describe, expect, test } from "bun:test";
import type { TimerPort } from "@aa/core";
import fc from "fast-check";
import { DEFAULT_IDLE_MINUTES, idleMinutes, startIdleTimer } from "#src/engagement/idle.ts";

/** A timer the test fires by hand; it keeps what is armed and when. */
function manualTimer() {
  const armed = new Set<{ ms: number; run: () => void }>();
  const timer: TimerPort = {
    after: (ms, run) => {
      const entry = { ms, run };
      armed.add(entry);
      return () => void armed.delete(entry);
    },
  };
  const fire = () => {
    for (const entry of [...armed]) {
      armed.delete(entry);
      entry.run();
    }
  };
  return { timer, armed, fire };
}

describe("idleMinutes", () => {
  test("15 by default; any whole number of minutes from 1 to a day", () => {
    expect(idleMinutes({})).toEqual({ ok: true, value: DEFAULT_IDLE_MINUTES });
    expect(idleMinutes({ AA_IDLE_LOCK_MINUTES: "" })).toEqual({ ok: true, value: 15 });
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1440 }), (minutes) => {
        expect(idleMinutes({ AA_IDLE_LOCK_MINUTES: String(minutes) })).toEqual({
          ok: true,
          value: minutes,
        });
      }),
    );
  });

  test("anything else is refused", () => {
    for (const bad of ["0", "1441", "-5", "2.5", "15m", " 15", "1e3", "99999"]) {
      const result = idleMinutes({ AA_IDLE_LOCK_MINUTES: bad });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("USER_INVALID_ARGUMENT");
    }
  });
});

describe("startIdleTimer", () => {
  test("fires once after the wait, and a touch starts the wait again", () => {
    const { timer, armed, fire } = manualTimer();
    let fired = 0;
    const idle = startIdleTimer(2, () => (fired += 1), timer);
    expect([...armed].map((a) => a.ms)).toEqual([120_000]);
    idle.touch();
    idle.touch();
    expect(armed.size).toBe(1);
    fire();
    expect(fired).toBe(1);
    idle.touch();
    fire();
    expect(fired).toBe(1);
  });

  test("stop disarms it", () => {
    const { timer, armed, fire } = manualTimer();
    let fired = 0;
    const idle = startIdleTimer(1, () => (fired += 1), timer);
    idle.stop();
    expect(armed.size).toBe(0);
    fire();
    expect(fired).toBe(0);
  });
});
