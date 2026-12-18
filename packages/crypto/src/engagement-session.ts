import { aaError, type EngagementId, err, ok, type Result } from "@aa/core";
import type { RootKey } from "#src/kdf.ts";

const LOCKED = aaError("USER_ENGAGEMENT_LOCKED", "The engagement is locked");
const listenersFailed = (failures: readonly unknown[]) =>
  aaError("INTERNAL_UNEXPECTED", "A lock listener failed", new AggregateError(failures));

/**
 * An unlocked engagement. It holds DK only as a non-extractable HKDF key, so DK's bytes are not in
 * JavaScript memory once unlock returns (they were zeroised after import). Subkeys are derived
 * from `rootKey()` per operation; whoever keeps one longer (the store caches its row keys) drops
 * it from an `onLock` listener, so that `lock()` drops every derived key too.
 */
export interface EngagementSession {
  readonly engagementId: EngagementId;
  readonly locked: boolean;
  /** DK, the root of every subkey; USER_ENGAGEMENT_LOCKED once locked. */
  rootKey(): Result<RootKey>;
  /**
   * Drops DK (BUILD-SPEC, Runtime rules), then calls the lock listeners. Never throws, so an idle
   * timer can call it: a listener that throws does not stop the others, and the failures come
   * back as one INTERNAL_UNEXPECTED (an `AggregateError` as its hidden cause) after DK and every
   * listener's keys are dropped. Idempotent: locking again is ok. A locked session cannot reopen.
   */
  lock(): Result<void>;
  /**
   * Calls `listener` once when the session locks (at once if it is already locked), after DK is
   * dropped. Returns a function that removes the listener.
   */
  onLock(listener: () => void): () => void;
}

/** Calls every listener even when one throws; reports the failures without throwing. */
function notify(listeners: readonly (() => void)[]): Result<void> {
  const failures: unknown[] = [];
  for (const listener of listeners) {
    try {
      listener();
    } catch (cause) {
      failures.push(cause);
    }
  }
  return failures.length > 0 ? err(listenersFailed(failures)) : ok(undefined);
}

export function openSession(engagementId: EngagementId, root: RootKey): EngagementSession {
  let held: RootKey | undefined = root;
  const listeners = new Set<() => void>();
  return {
    engagementId,
    get locked() {
      return held === undefined;
    },
    rootKey: () => (held === undefined ? err(LOCKED) : ok(held)),
    lock() {
      if (held === undefined) return ok(undefined);
      held = undefined;
      const pending = [...listeners];
      listeners.clear();
      return notify(pending);
    },
    onLock(listener) {
      if (held === undefined) {
        listener();
        return () => {};
      }
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/**
 * Keeps `value` (a subkey of DK, or plaintext opened with one) only while `session` is unlocked:
 * at lock it is dropped and `clear` runs on it once (to zeroise buffers). The returned getter
 * gives the value while unlocked and USER_ENGAGEMENT_LOCKED afterwards, so an index or cache that
 * outlives the lock hands nothing out.
 */
export function heldUntilLock<T>(
  session: EngagementSession,
  value: T,
  clear?: (value: T) => void,
): () => Result<T> {
  let held: { readonly value: T } | undefined = { value };
  session.onLock(() => {
    const dropped = held;
    held = undefined;
    if (dropped !== undefined) clear?.(dropped.value);
  });
  return () => (held !== undefined && session.rootKey().ok ? ok(held.value) : err(LOCKED));
}
