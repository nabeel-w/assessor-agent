import {
  checkDestructionRecord,
  destructionRecordText,
  signDestructionRecord,
  verifyAuditLog,
} from "@aa/audit";
import {
  type AaError,
  type AaErrorCode,
  aaError,
  type DestroyReport,
  type DestructionRecord,
  EngagementId,
  err,
  isKeychainUnavailable,
  type KeyStorePort,
  ok,
  type Result,
} from "@aa/core";
import {
  type AuditSigner,
  auditKeyPinEntryName,
  kekEntryName,
  openAuditSigningKey,
} from "@aa/crypto";
import {
  destructionRecordPath,
  type EngagementPaths,
  engagementPaths,
  readDestructionRecord,
  removeDestructionRecord,
  removeEngagementFolder,
  setAsideManifest,
  shredManifest,
  writeDestructionRecord,
} from "@aa/store";
import { type LoadedManifest, loadManifest } from "#src/engagement/manifest.ts";
import { readPinnedAuditKey } from "#src/engagement/pin.ts";
import { type EngagementDeps, type UnlockedKeys, unlockKeys } from "#src/engagement/session.ts";

const UNFINISHED =
  "The engagement is past the point of no return and its destruction record is kept, but erasing it did not finish: run aa destroy again";
const unfinished = (cause: AaError) => aaError("INTERNAL_IO", UNFINISHED, cause);
const notSetAside = (cause: AaError) =>
  aaError(
    "INTERNAL_IO",
    "Not destroyed: engagement.toml could not be set aside, so the record was withdrawn; the passphrase and the recovery code still unlock it (the OS keychain may no longer)",
    cause,
  );
const OTHER_RECORD = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The destruction record is another engagement's",
);
const auditWarning = (status: string) =>
  `aa: warning: the audit log was ${status} when the engagement was destroyed; the destruction record says so\n`;

/** Load errors a destroy past its point of no return leaves: no manifest, or one that is shredded. */
const PAST_NO_RETURN: ReadonlySet<AaErrorCode> = new Set(["USER_NOT_FOUND", "SECURITY_REFUSED"]);

/** A keychain call that did its job, or found no keychain to do it in (headless Linux). */
const keychainDone = (result: Result<unknown>): Result<void> =>
  result.ok || isKeychainUnavailable(result.error) ? ok(undefined) : result;

/** The audit log's state, as verify finds it against the engagement's own key, signed. */
async function signRecord(
  dataRoot: string,
  { manifest }: LoadedManifest,
  keys: UnlockedKeys,
  deps: EngagementDeps,
): Promise<Result<{ record: DestructionRecord; signer: AuditSigner }>> {
  const root = keys.session.rootKey();
  if (!root.ok) return root;
  const signer = await openAuditSigningKey(root.value, manifest.id, manifest.auditKey);
  if (!signer.ok) return signer;
  const publicKey = signer.value.publicKey;
  const audit = await verifyAuditLog(dataRoot, manifest.id, { publicKey });
  if (!audit.ok) return audit;
  const record = await signDestructionRecord(signer.value, {
    engagementId: manifest.id,
    destroyedAt: deps.clock.now().toString(),
    auditStatus: audit.value.status,
    auditEntries: audit.value.entries,
    auditHead: audit.value.head,
  });
  return record.ok ? ok({ record: record.value, signer: signer.value }) : record;
}

/** Writes the record and reads it back: nothing is erased unless the kept copy verifies. */
async function keepRecord(
  dataRoot: string,
  record: DestructionRecord,
  publicKey: Uint8Array,
): Promise<Result<string>> {
  const path = await writeDestructionRecord(
    dataRoot,
    record.engagementId,
    destructionRecordText(record),
  );
  if (!path.ok) return path;
  const text = await readDestructionRecord(dataRoot, record.engagementId);
  if (!text.ok) return text;
  const checked = await checkDestructionRecord(text.value ?? "", publicKey);
  return checked.ok ? path : checked;
}

/** Deletes the KEK from the OS keychain; done when there is none, or no keychain. */
const eraseKek = async (id: EngagementId, keyStore: KeyStorePort): Promise<Result<void>> =>
  keychainDone(await keyStore.delete(kekEntryName(id)));

/**
 * Everything after the point of no return, each step safe to repeat, so a re-run finishes what
 * a failure or a crash left: the manifest set aside (and one still at its usual name), the
 * folder, and last the pinned public key, which a re-run checks the record against.
 */
async function finishErase(
  id: EngagementId,
  paths: EngagementPaths,
  deps: EngagementDeps,
): Promise<Result<void>> {
  const shredded = await shredManifest(paths);
  const removed = shredded.ok ? await removeEngagementFolder(paths) : shredded;
  const unpinned = removed.ok
    ? keychainDone(await deps.keyStore.delete(auditKeyPinEntryName(id)))
    : removed;
  return unpinned.ok ? unpinned : err(unfinished(unpinned.error));
}

/**
 * The record an earlier destroy kept, checked: signed by the pinned audit key when one is pinned,
 * else by the key it names, and for this engagement. Null when there is none.
 */
async function keptRecord(
  dataRoot: string,
  engagementId: EngagementId,
  keyStore: KeyStorePort,
): Promise<Result<DestructionRecord | null>> {
  const text = await readDestructionRecord(dataRoot, engagementId);
  if (!text.ok) return text;
  if (text.value === null) return ok(null);
  const pinned = await readPinnedAuditKey(keyStore, engagementId);
  if (!pinned.ok) return pinned;
  const record = await checkDestructionRecord(text.value, pinned.value);
  if (!record.ok) return record;
  return record.value.engagementId === engagementId ? record : err(OTHER_RECORD);
}

/**
 * An engagement past the point of no return: its manifest set aside or no longer parsing, and a
 * valid destruction record kept. Finishes the erase; null when there is no record, so the
 * engagement is unknown (or its manifest is simply broken) and the load error stands.
 */
async function finishEarlierDestroy(
  dataRoot: string,
  engagementId: string,
  deps: EngagementDeps,
): Promise<Result<DestroyReport> | null> {
  const id = EngagementId.safeParse(engagementId);
  const paths = engagementPaths(dataRoot, engagementId);
  const recordPath = destructionRecordPath(dataRoot, engagementId);
  if (!id.success || !paths.ok || !recordPath.ok) return null;
  const record = await keptRecord(dataRoot, id.data, deps.keyStore);
  if (!record.ok || record.value === null) return record.ok ? null : record;
  // The KEK again: the earlier run may have stopped before or while erasing it.
  const kek = await eraseKek(id.data, deps.keyStore);
  const finished = kek.ok
    ? await finishErase(id.data, paths.value, deps)
    : err(unfinished(kek.error));
  return finished.ok ? ok({ recordPath: recordPath.value, record: record.value }) : finished;
}

/**
 * Erases an unlocked engagement. The record is kept and verified first. Then the KEK is deleted
 * and the manifest set aside: if either fails, the manifest is still intact, so the record is
 * withdrawn. Setting the manifest aside is the point of no return; after it, the record stays and
 * any failure is for a re-run to finish.
 */
async function destroyUnlocked(
  dataRoot: string,
  loaded: LoadedManifest,
  keys: UnlockedKeys,
  deps: EngagementDeps,
): Promise<Result<DestroyReport>> {
  const { manifest, paths } = loaded;
  const signed = await signRecord(dataRoot, loaded, keys, deps);
  if (!signed.ok) return signed;
  const { record, signer } = signed.value;
  const recordPath = await keepRecord(dataRoot, record, signer.publicKey);
  if (!recordPath.ok) return recordPath;
  const kek = await eraseKek(manifest.id, deps.keyStore);
  const setAside = kek.ok ? await setAsideManifest(paths) : kek;
  if (!setAside.ok) {
    await removeDestructionRecord(dataRoot, manifest.id);
    return err(kek.ok ? notSetAside(setAside.error) : setAside.error);
  }
  const finished = await finishErase(manifest.id, paths, deps);
  if (!finished.ok) return finished;
  if (record.auditStatus !== "intact") deps.warn(auditWarning(record.auditStatus));
  return ok({ recordPath: recordPath.value, record });
}

/**
 * `aa destroy` (SR-13; BUILD-SPEC, Runtime rules): after the passphrase or the recovery code has
 * unlocked the engagement (never the keychain alone, since this cannot be undone), signs a
 * destruction record with its audit key and keeps it outside the folder, erases the KEK and the
 * manifest that holds every other wrap of the data key (crypto-shredding on this device), then
 * removes the files. Copies of `engagement.toml` made before (backups, snapshots, old SSD blocks)
 * are out of its reach: with the passphrase or the recovery code they still open any surviving
 * copy of the data. Once past the point of no return the record is never withdrawn, and a run
 * on an engagement whose manifest is set aside or broken finishes the erase when a valid record
 * is kept.
 */
export async function destroyEngagement(
  dataRoot: string,
  engagementId: string,
  recovery: boolean,
  deps: EngagementDeps,
): Promise<Result<DestroyReport>> {
  const loaded = await loadManifest(dataRoot, engagementId);
  if (!loaded.ok) {
    const earlier = PAST_NO_RETURN.has(loaded.error.code)
      ? await finishEarlierDestroy(dataRoot, engagementId, deps)
      : null;
    return earlier ?? loaded;
  }
  const keys = await unlockKeys(loaded.value.manifest, recovery ? "recovery" : "passphrase", deps);
  if (!keys.ok) return keys;
  try {
    return await destroyUnlocked(dataRoot, loaded.value, keys.value, deps);
  } finally {
    keys.value.session.lock();
  }
}
