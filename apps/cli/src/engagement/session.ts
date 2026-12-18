import { type AuditHead, type AuditLog, lockedEvent, openAuditLog } from "@aa/audit";
import {
  type AaError,
  aaError,
  type ClockPort,
  type EngagementId,
  type EngagementManifest,
  err,
  type KeyStorePort,
  type LockReason,
  map,
  ok,
  type Result,
  type UnlockMethod,
} from "@aa/core";
import {
  type EngagementSession,
  type UnlockSecret,
  unlockEngagementKeys,
  unlockWithFallback,
} from "@aa/crypto";
import {
  ENGAGEMENT_TABLE,
  type EngagementStore,
  type InstanceLock,
  lockEngagementInstance,
  openStore,
  readDestructionRecord,
  removeDestructionRecord,
} from "@aa/store";
import { type LoadedManifest, loadManifest } from "#src/engagement/manifest.ts";
import { readPassphrase, readRecoveryCode, type SecretDeps } from "#src/engagement/secrets.ts";

/** What opening an engagement needs from outside. */
export interface EngagementDeps extends SecretDeps {
  readonly keyStore: KeyStorePort;
  readonly clock: ClockPort;
}

/** The engagement's keys, unlocked by one of its wraps. */
export interface UnlockedKeys {
  readonly session: EngagementSession;
  readonly via: UnlockMethod;
  /** Why the keychain did not unlock it, when the passphrase did. */
  readonly keychainError: AaError | null;
}

/**
 * Which secret may unlock: `any` tries the keychain first and asks for the passphrase only when
 * it cannot (headless, no KEK, a stale KEK); `passphrase` and `recovery` ask for that secret.
 */
export type UnlockWith = "any" | "passphrase" | "recovery";

/** Unlocks the keys of the engagement `manifest` describes (BUILD-SPEC, Key hierarchy). */
export async function unlockKeys(
  manifest: EngagementManifest,
  method: UnlockWith,
  deps: EngagementDeps,
): Promise<Result<UnlockedKeys>> {
  const keyStore = { keyStore: deps.keyStore };
  const askPassphrase = () => readPassphrase(deps, "unlock");
  if (method !== "any") {
    const asked = method === "recovery" ? await readRecoveryCode(deps) : await askPassphrase();
    if (!asked.ok) return asked;
    const secret: UnlockSecret =
      method === "recovery"
        ? { kind: "recovery", code: asked.value }
        : { kind: "passphrase", passphrase: asked.value };
    const session = await unlockEngagementKeys(manifest.id, manifest.keys, secret, keyStore);
    return map(
      session,
      (opened): UnlockedKeys => ({ session: opened, via: method, keychainError: null }),
    );
  }
  const opened = await unlockWithFallback(manifest.id, manifest.keys, askPassphrase, keyStore);
  return map(opened, (outcome) => ({
    session: outcome.session,
    via: outcome.via,
    // An engagement made with no keychain has nothing for the keychain to explain.
    keychainError:
      outcome.via === "passphrase" && manifest.keys.keychain !== undefined
        ? outcome.keychainError
        : null,
  }));
}

/** An unlocked engagement: its store and its audit log open for appending. */
export interface OpenEngagement extends LoadedManifest, UnlockedKeys {
  readonly store: EngagementStore;
  readonly log: AuditLog;
}

const ROW_MISSING = aaError("SECURITY_TAMPER_DETECTED", "The engagement's own record is missing");
const ROW_MISMATCH = aaError(
  "SECURITY_TAMPER_DETECTED",
  "engagement.toml does not match the engagement's own record",
);

/**
 * Checks the plaintext manifest against what only the data key vouches for: the encrypted
 * engagement row (classification, ISM version, creation time) and the sealed `engagement.created`
 * entry (the model endpoint, which is the egress allow-list). An edited `engagement.toml`, to
 * slip past the hosted-provider gate or send chunks to another host, is tampering.
 */
async function checkManifest(
  store: EngagementStore,
  manifest: EngagementManifest,
  log: AuditLog,
): Promise<Result<void>> {
  const row = await store.get(ENGAGEMENT_TABLE, manifest.id);
  if (!row.ok) return row;
  if (row.value === null) return err(ROW_MISSING);
  const same =
    row.value.classification === manifest.classification &&
    row.value.ismVersion === manifest.ismVersion &&
    row.value.createdAt === manifest.createdAt &&
    log.created.endpoint === manifest.endpoint;
  return same ? ok(undefined) : err(ROW_MISMATCH);
}

const staleRecordStuck = (cause: AaError) =>
  aaError(
    "INTERNAL_IO",
    "A destruction record is kept for this engagement, which is not destroyed, and it could not be removed: remove it from the data folder's destroyed/ folder",
    cause,
  );

/**
 * A destruction record kept for an engagement whose manifest still loads and unlocks is premature
 * by construction: a destroy stopped before its point of no return and could not withdraw it (or
 * was killed first). Left there, it would let a later `aa destroy` that finds the manifest gone
 * finish an erase that never began, with no secret. So it is removed, the removal audited first;
 * one that cannot be removed stops the command.
 */
async function removeStaleRecord(
  dataRoot: string,
  engagementId: EngagementId,
  log: AuditLog,
): Promise<Result<void>> {
  const text = await readDestructionRecord(dataRoot, engagementId);
  if (!text.ok) return text;
  if (text.value === null) return ok(undefined);
  const audited = await log.append("system", { action: "destroy.record_removed", payload: {} });
  if (!audited.ok) return audited;
  const removed = await removeDestructionRecord(dataRoot, engagementId);
  return removed.ok ? removed : err(staleRecordStuck(removed.error));
}

/** The steps after unlock; on any failure the caller closes the store and locks the session. */
async function openLogged(
  dataRoot: string,
  loaded: LoadedManifest,
  keys: UnlockedKeys,
  store: EngagementStore,
  deps: EngagementDeps,
): Promise<Result<OpenEngagement>> {
  const { manifest } = loaded;
  // Never `createAuditLog`: a log that does not open (deleted rows, a missing seal) is a stop.
  const log = await openAuditLog({
    store,
    session: keys.session,
    signingKey: manifest.auditKey,
    clock: deps.clock,
  });
  if (!log.ok) return log;
  const row = await checkManifest(store, manifest, log.value);
  if (!row.ok) return row;
  const unlocked = await log.value.append("assessor", {
    action: "engagement.unlocked",
    payload: { via: keys.via },
  });
  if (!unlocked.ok) return unlocked;
  const stale = await removeStaleRecord(dataRoot, manifest.id, log.value);
  return stale.ok ? ok({ ...loaded, ...keys, store, log: log.value }) : stale;
}

/** The single-instance lock each open engagement holds until it is closed (issue #103). */
const instanceLocks = new WeakMap<OpenEngagement, InstanceLock>();

/** Unlocks the keys, opens the store and the log; on any failure undoes what it opened. */
async function unlockAndOpen(
  dataRoot: string,
  loaded: LoadedManifest,
  method: UnlockWith,
  deps: EngagementDeps,
): Promise<Result<OpenEngagement>> {
  const keys = await unlockKeys(loaded.manifest, method, deps);
  if (!keys.ok) return keys;
  const store = await openStore(dataRoot, keys.value.session);
  if (!store.ok) {
    keys.value.session.lock();
    return store;
  }
  const opened = await openLogged(dataRoot, loaded, keys.value, store.value, deps);
  if (!opened.ok) {
    await store.value.close();
    keys.value.session.lock();
  }
  return opened;
}

/**
 * Opens an engagement for one command (each `aa` process is one session; principle P6): loads
 * its manifest, takes the engagement's single-instance lock (a second `aa` on it stops here with
 * USER_CONFLICT, before the secret is asked or the store and the audit log are opened), unlocks
 * its keys, opens its store and its audit log, which checks the chain and
 * the seal with the data key, checks the manifest against the engagement row and the log's
 * creation entry, records `engagement.unlocked`, and removes a premature destruction record. Any
 * failure after the unlock closes the store, locks the session and drops the instance lock before
 * it returns.
 */
export async function openEngagement(
  dataRoot: string,
  engagementId: string,
  method: UnlockWith,
  deps: EngagementDeps,
): Promise<Result<OpenEngagement>> {
  const loaded = await loadManifest(dataRoot, engagementId);
  if (!loaded.ok) return loaded;
  const instance = lockEngagementInstance(dataRoot, loaded.value.manifest.id);
  if (!instance.ok) return instance;
  const opened = await unlockAndOpen(dataRoot, loaded.value, method, deps);
  if (opened.ok) instanceLocks.set(opened.value, instance.value);
  else instance.value.release();
  return opened;
}

/** Each engagement's first close, so that a second (the idle lock, then exit) is the same one. */
const closing = new WeakMap<OpenEngagement, Promise<Result<AuditHead>>>();

/**
 * Ends the session: records `engagement.locked` with `reason`, closes the store, locks the
 * session, which drops the data key and every key derived from it, and drops the instance lock.
 * The store is closed, the session locked and the lock dropped even when the record fails; the
 * first failure is returned. Only the first call
 * does this: a later one (the command's exit after the idle lock fired) returns its result.
 */
export function closeEngagement(
  engagement: OpenEngagement,
  reason: LockReason,
): Promise<Result<AuditHead>> {
  const first = closing.get(engagement) ?? lockAndClose(engagement, reason);
  closing.set(engagement, first);
  return first;
}

async function lockAndClose(
  engagement: OpenEngagement,
  reason: LockReason,
): Promise<Result<AuditHead>> {
  const event = lockedEvent(engagement.store, reason);
  const locked = event.ok ? await engagement.log.append("system", event.value) : event;
  const closed = await engagement.store.close();
  const dropped = engagement.session.lock();
  instanceLocks.get(engagement)?.release();
  if (!locked.ok) return locked;
  if (!closed.ok) return closed;
  return dropped.ok ? locked : dropped;
}

/**
 * Opens the engagement (any secret), runs `use` on it and closes it again with reason `exit`,
 * whatever `use` returned: one session per command (principle P6). `use`'s error comes first;
 * when it succeeded, a failed close is the result.
 */
export async function withEngagement<T>(
  dataRoot: string,
  engagementId: string,
  deps: EngagementDeps,
  use: (engagement: OpenEngagement) => Promise<Result<T>>,
): Promise<Result<T>> {
  const opened = await openEngagement(dataRoot, engagementId, "any", deps);
  if (!opened.ok) return opened;
  const used = await use(opened.value);
  const closed = await closeEngagement(opened.value, "exit");
  if (!used.ok) return used;
  return closed.ok ? used : closed;
}
