import { aaError, type EngagementId, err, ok, type Result } from "@aa/core";
import type { RootKey } from "#src/kdf.ts";

const LOCKED = aaError("USER_ENGAGEMENT_LOCKED", "The engagement is locked");

/**
 * An unlocked engagement. It holds DK only as a non-extractable HKDF key, so DK's bytes are not in
 * JavaScript memory once unlock returns (they were zeroised after import). Subkeys are derived
 * from `rootKey()` per operation and must not be kept beyond it, so that `lock()` drops them too.
 */
export interface EngagementSession {
  readonly engagementId: EngagementId;
  readonly locked: boolean;
  /** DK, the root of every subkey; USER_ENGAGEMENT_LOCKED once locked. */
  rootKey(): Result<RootKey>;
  /** Drops DK (BUILD-SPEC, Runtime rules). Idempotent; a locked session cannot be reopened. */
  lock(): void;
}

export function openSession(engagementId: EngagementId, root: RootKey): EngagementSession {
  let held: RootKey | undefined = root;
  return {
    engagementId,
    get locked() {
      return held === undefined;
    },
    rootKey: () => (held === undefined ? err(LOCKED) : ok(held)),
    lock() {
      held = undefined;
    },
  };
}
