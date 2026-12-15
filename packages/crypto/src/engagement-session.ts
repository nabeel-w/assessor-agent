import { aaError, type EngagementId, err, ok, type Result } from "@aa/core";
import type { RootKey } from "#src/kdf.ts";

const LOCKED = aaError("USER_ENGAGEMENT_LOCKED", "The engagement is locked");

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
  /** Drops DK (BUILD-SPEC, Runtime rules). Idempotent; a locked session cannot be reopened. */
  lock(): void;
  /**
   * Calls `listener` once when the session locks (at once if it is already locked), after DK is
   * dropped. Returns a function that removes the listener.
   */
  onLock(listener: () => void): () => void;
}

/** Calls every listener even when one throws, then throws the first error. */
function notify(listeners: readonly (() => void)[]): void {
  const failures: unknown[] = [];
  for (const listener of listeners) {
    try {
      listener();
    } catch (cause) {
      failures.push(cause);
    }
  }
  if (failures.length > 0) throw failures[0];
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
      if (held === undefined) return;
      held = undefined;
      const pending = [...listeners];
      listeners.clear();
      notify(pending);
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
