import { type AuditHead, type AuditLog, openAuditLog } from "@aa/audit";
import {
  type AaError,
  aaError,
  type ClockPort,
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
import { ENGAGEMENT_TABLE, type EngagementStore, openStore } from "@aa/store";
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

/** The steps after unlock; on any failure the caller closes the store and locks the session. */
async function openLogged(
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
  return unlocked.ok ? ok({ ...loaded, ...keys, store, log: log.value }) : unlocked;
}

/**
 * Opens an engagement for one command (each `aa` process is one session; principle P6): loads
 * its manifest, unlocks its keys, opens its store and its audit log, which checks the chain and
 * the seal with the data key, checks the manifest against the engagement row and the log's
 * creation entry, and records `engagement.unlocked`. Any
 * failure after the unlock closes the store and locks the session before it returns.
 */
export async function openEngagement(
  dataRoot: string,
  engagementId: string,
  method: UnlockWith,
  deps: EngagementDeps,
): Promise<Result<OpenEngagement>> {
  const loaded = await loadManifest(dataRoot, engagementId);
  if (!loaded.ok) return loaded;
  const keys = await unlockKeys(loaded.value.manifest, method, deps);
  if (!keys.ok) return keys;
  const store = await openStore(dataRoot, keys.value.session);
  if (!store.ok) {
    keys.value.session.lock();
    return store;
  }
  const opened = await openLogged(loaded.value, keys.value, store.value, deps);
  if (!opened.ok) {
    await store.value.close();
    keys.value.session.lock();
  }
  return opened;
}

/**
 * Ends the session: records `engagement.locked` with `reason`, closes the store and locks the
 * session, which drops the data key and every key derived from it. The store is closed and the
 * session locked even when the record fails; the first failure is returned.
 */
export async function closeEngagement(
  engagement: OpenEngagement,
  reason: LockReason,
): Promise<Result<AuditHead>> {
  const locked = await engagement.log.append("system", {
    action: "engagement.locked",
    payload: { reason },
  });
  const closed = await engagement.store.close();
  const dropped = engagement.session.lock();
  if (!locked.ok) return locked;
  if (!closed.ok) return closed;
  return dropped.ok ? locked : dropped;
}
