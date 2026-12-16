import {
  checkDestructionRecord,
  destructionRecordText,
  signDestructionRecord,
  verifyAuditLog,
} from "@aa/audit";
import {
  aaError,
  type DestroyReport,
  DestructionRecord,
  type EngagementId,
  err,
  ok,
  parseJson,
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
  shredManifest,
  writeDestructionRecord,
} from "@aa/store";
import { type LoadedManifest, loadManifest } from "#src/engagement/manifest.ts";
import { type EngagementDeps, type UnlockedKeys, unlockKeys } from "#src/engagement/session.ts";

const RECORD_MALFORMED = aaError("SECURITY_TAMPER_DETECTED", "The destruction record is malformed");
const filesLeft = (cause: unknown) =>
  aaError(
    "INTERNAL_IO",
    "The keys are erased and the destruction record is kept, but some files remain: run aa destroy again to remove them",
    cause,
  );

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

/**
 * Crypto-shredding: the KEK in the keychain (none on a headless machine), then `engagement.toml`,
 * which holds every other wrap of the data key and the sealed audit signing key.
 */
async function eraseKeys(
  id: EngagementId,
  paths: EngagementPaths,
  deps: EngagementDeps,
): Promise<Result<void>> {
  const kek = await deps.keyStore.delete(kekEntryName(id));
  if (!kek.ok && kek.error.code !== "INTERNAL_KEYCHAIN_UNAVAILABLE") return kek;
  return shredManifest(paths);
}

/**
 * An engagement whose manifest is already gone but whose record is here: an earlier destroy that
 * erased the keys and could not remove every file. Removes what is left; null when there is no
 * record, so the engagement is simply unknown.
 */
async function finishEarlierDestroy(
  dataRoot: string,
  engagementId: string,
): Promise<Result<DestroyReport> | null> {
  const paths = engagementPaths(dataRoot, engagementId);
  if (!paths.ok) return paths;
  const recordPath = destructionRecordPath(dataRoot, engagementId);
  if (!recordPath.ok) return recordPath;
  const text = await readDestructionRecord(dataRoot, engagementId);
  if (!text.ok) return text;
  if (text.value === null) return null;
  const record = parseJson(DestructionRecord, text.value, () => RECORD_MALFORMED);
  if (!record.ok) return record;
  const removed = await removeEngagementFolder(paths.value);
  if (!removed.ok) return removed;
  return ok({ recordPath: recordPath.value, record: record.value });
}

/** Erases an unlocked engagement: record kept, keys erased, files removed, in that order. */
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
  const erased = await eraseKeys(manifest.id, paths, deps);
  if (!erased.ok) {
    await removeDestructionRecord(dataRoot, manifest.id);
    return erased;
  }
  // The pin is a public key: a stale one is harmless, so failing to delete it stops nothing.
  await deps.keyStore.delete(auditKeyPinEntryName(manifest.id));
  const removed = await removeEngagementFolder(paths);
  return removed.ok ? ok({ recordPath: recordPath.value, record }) : err(filesLeft(removed.error));
}

/**
 * `aa destroy` (SR-13; BUILD-SPEC, Runtime rules): after the passphrase or the recovery code has
 * unlocked the engagement (never the keychain alone, since this cannot be undone), signs a
 * destruction record with its audit key and keeps it outside the folder, erases the wrapped keys
 * (crypto-shredding), then removes the files. The record is written first and verified, and is
 * removed again if the keys could not be erased; once they are, the engagement is gone, and a
 * failure to remove a file is reported for `aa destroy` to finish on a second run.
 */
export async function destroyEngagement(
  dataRoot: string,
  engagementId: string,
  recovery: boolean,
  deps: EngagementDeps,
): Promise<Result<DestroyReport>> {
  const loaded = await loadManifest(dataRoot, engagementId);
  if (!loaded.ok) {
    const earlier =
      loaded.error.code === "USER_NOT_FOUND"
        ? await finishEarlierDestroy(dataRoot, engagementId)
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
