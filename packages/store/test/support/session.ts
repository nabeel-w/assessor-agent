import { afterAll } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AaErrorCode,
  aaError,
  type BlobId,
  EngagementId,
  err,
  memoryKeyStore,
  ok,
  type Result,
} from "@aa/core";
import {
  createEngagementKeys,
  type EngagementSession,
  importRootKey,
  KEY_BYTES,
  randomBytes,
  sha256Of,
} from "@aa/crypto";
import type { EngagementStore } from "#src/index.ts";
import { openStore } from "#src/store.ts";

/** The value of an Ok result; fails the test on an Err. */
export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.value;
}

/** The error code of an Err result; fails the test on an Ok. */
export function errorCode<T>(result: Result<T>): AaErrorCode {
  if (result.ok) throw new Error("expected an error");
  return result.error.code;
}

/** A real engagement session from the key hierarchy (one Argon2id run at the spec's cost). */
export async function newSession(): Promise<EngagementSession> {
  const keys = await createEngagementKeys(
    {
      engagementId: EngagementId.generate(),
      passphrase: "synthetic test passphrase",
      recovery: false,
    },
    { keyStore: memoryKeyStore({ available: false }) },
  );
  return unwrap(keys).session;
}

/**
 * A session whose DK stays available after its lock listeners run, so a test can see whether a
 * cache was really dropped (a real session cannot be used again once locked). `setLocked` makes
 * `rootKey` refuse, or give DK again, without calling the listeners.
 */
export async function reusableSession() {
  const root = unwrap(await importRootKey(randomBytes(KEY_BYTES)));
  const listeners = new Set<() => void>();
  let locked = false;
  const session: EngagementSession = {
    engagementId: EngagementId.generate(),
    get locked() {
      return locked;
    },
    rootKey: () => (locked ? err(aaError("USER_ENGAGEMENT_LOCKED", "locked")) : ok(root)),
    lock: () => {
      locked = true;
      return ok(undefined);
    },
    onLock(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return {
    session,
    setLocked: (value: boolean) => {
      locked = value;
    },
    fireLock: () => {
      for (const listener of listeners) listener();
    },
    listeners,
  };
}

/** A fresh data root under the OS temp folder, removed when the test file ends. */
export async function tempDataRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "aa-store-test-"));
  afterAll(() => rm(root, { recursive: true, force: true }));
  return root;
}

/** An open store for a new engagement in a fresh data root. */
export async function newStore(): Promise<{ store: EngagementStore; session: EngagementSession }> {
  const session = await newSession();
  const store = unwrap(await openStore(await tempDataRoot(), session));
  return { store, session };
}

export async function* bytesSource(...pieces: Uint8Array[]): AsyncGenerator<Uint8Array> {
  for (const piece of pieces) yield piece;
}

/** Collects what a read hands its sink, copying each chunk before the store zeroises it. */
export function collectingSink() {
  const chunks: Uint8Array[] = [];
  return {
    sink: (chunk: Uint8Array) => void chunks.push(chunk.slice()),
    bytes: () => Buffer.concat(chunks),
  };
}

/** What `readEvidence` needs of an evidence file: its blob id and the SHA-256 of `content`. */
export const evidenceRef = (blobId: BlobId, content: Uint8Array = new Uint8Array()) => ({
  blobId,
  sha256: sha256Of(content).toHex(),
});
