import { aaError, err, ok, type Result, type TimerPort } from "@aa/core";
import type { Env } from "#src/data-root.ts";

/** Minutes without a key before an interactive session locks (BUILD-SPEC, Runtime rules). */
export const DEFAULT_IDLE_MINUTES = 15;
/** The variable that changes it, in whole minutes from 1 to a day. */
export const IDLE_VARIABLE = "AA_IDLE_LOCK_MINUTES";
const MAX_IDLE_MINUTES = 24 * 60;

const BAD_IDLE = aaError(
  "USER_INVALID_ARGUMENT",
  `${IDLE_VARIABLE} must be a whole number of minutes from 1 to ${MAX_IDLE_MINUTES}`,
);

/** The idle lock's delay in minutes: `AA_IDLE_LOCK_MINUTES` when set, else 15. */
export function idleMinutes(env: Env): Result<number> {
  const given = env[IDLE_VARIABLE];
  if (given === undefined || given === "") return ok(DEFAULT_IDLE_MINUTES);
  const minutes = /^\d{1,4}$/.test(given) ? Number(given) : Number.NaN;
  return minutes >= 1 && minutes <= MAX_IDLE_MINUTES ? ok(minutes) : err(BAD_IDLE);
}

/** An armed idle lock: `touch` on each key restarts the wait; `stop` disarms it. */
export interface IdleTimer {
  touch(): void;
  stop(): void;
}

/** Calls `onIdle` once, after `minutes` with no `touch`; never after `stop`. */
export function startIdleTimer(minutes: number, onIdle: () => void, timer: TimerPort): IdleTimer {
  const ms = minutes * 60_000;
  let cancel: (() => void) | undefined;
  const arm = () => {
    cancel = timer.after(ms, () => {
      cancel = undefined;
      onIdle();
    });
  };
  arm();
  return {
    touch() {
      if (cancel === undefined) return;
      cancel();
      arm();
    },
    stop() {
      cancel?.();
      cancel = undefined;
    },
  };
}
