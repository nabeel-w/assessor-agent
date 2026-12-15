/**
 * Source of the current time. Uses `Temporal.Instant` rather than `Date`: Bun 1.4.4 ships
 * `Temporal` at runtime and TypeScript 7 types it, so no dependency is needed, and an Instant
 * is immutable and exact to the nanosecond, unlike a mutable `Date`.
 */
export interface ClockPort {
  now(): Temporal.Instant;
}

export const systemClock: ClockPort = { now: () => Temporal.Now.instant() };

/** A clock frozen at one instant, for tests. Accepts an Instant or an ISO 8601 string with offset. */
export function fixedClock(at: Temporal.Instant | string): ClockPort {
  const instant = typeof at === "string" ? Temporal.Instant.from(at) : at;
  return { now: () => instant };
}
