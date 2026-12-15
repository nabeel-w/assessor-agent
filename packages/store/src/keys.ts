import { aaError, type BlobId, err, ok, type Result } from "@aa/core";
import {
  type AeadKey,
  aeadKeyLabel,
  deriveAeadKey,
  deriveFileKey,
  type EngagementSession,
  type FileKey,
  importRootKey,
  KEY_BYTES,
  type RootKey,
  randomBytes,
  zeroise,
} from "@aa/crypto";

/**
 * The keys the store uses, all from `@aa/crypto`. Row keys, HKDF(DK, `row/<table>`), are cached
 * per table, and temp files use a random root that is never stored, so a temp file left behind by
 * a crash cannot be decrypted by anyone. Both are dropped when the session locks (issue #93) or
 * the store closes; file keys are derived per operation and never kept.
 */
const CLOSED = aaError("INTERNAL_UNEXPECTED", "The engagement store is closed");

export interface StoreKeys {
  /** Ok while the store is open and the session unlocked: the check every store method makes. */
  usable(): Result<void>;
  rowKey(table: string): Promise<Result<AeadKey>>;
  fileKey(blobId: BlobId): Promise<Result<FileKey>>;
  tempFileKey(tempId: BlobId): Promise<Result<FileKey>>;
  /** Drops the cached keys and stops listening for the lock; no key is handed out afterwards. */
  dispose(): void;
}

async function randomRoot(): Promise<Result<RootKey>> {
  const bytes = randomBytes(KEY_BYTES);
  try {
    return await importRootKey(bytes);
  } finally {
    zeroise(bytes);
  }
}

export function storeKeys(session: EngagementSession): StoreKeys {
  const rowKeys = new Map<string, AeadKey>();
  let disposed = false;
  /** A promise, so concurrent first uses share one root instead of racing to make two. */
  let tempRoot: Promise<Result<RootKey>> | undefined;
  const drop = () => {
    rowKeys.clear();
    tempRoot = undefined;
  };
  const stopListening = session.onLock(drop);

  /** DK while unlocked; whatever was cached is dropped as soon as it is not. */
  const root = (): Result<RootKey> => {
    const key = disposed ? err(CLOSED) : session.rootKey();
    if (!key.ok) drop();
    return key;
  };

  return {
    usable() {
      const dk = root();
      return dk.ok ? ok(undefined) : dk;
    },
    async rowKey(table) {
      const dk = root();
      if (!dk.ok) return dk;
      const cached = rowKeys.get(table);
      if (cached !== undefined) return ok(cached);
      const derived = await deriveAeadKey(dk.value, aeadKeyLabel.row(table));
      // Not kept if the session locked, or the store closed, while the key was being derived.
      if (derived.ok && root().ok) rowKeys.set(table, derived.value);
      return derived;
    },
    async fileKey(blobId) {
      const dk = root();
      return dk.ok ? deriveFileKey(dk.value, blobId) : dk;
    },
    async tempFileKey(tempId) {
      const dk = root();
      if (!dk.ok) return dk;
      tempRoot ??= randomRoot();
      const temp = await tempRoot;
      if (!temp.ok) {
        tempRoot = undefined;
        return temp;
      }
      const still = root();
      return still.ok ? deriveFileKey(temp.value, tempId) : still;
    },
    dispose() {
      disposed = true;
      drop();
      stopListening();
    },
  };
}
