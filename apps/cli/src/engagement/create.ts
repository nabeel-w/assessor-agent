import { createAuditLog, lockedEvent } from "@aa/audit";
import {
  type Classification,
  type ClockPort,
  ENGAGEMENT_MANIFEST_FORMAT_VERSION,
  EngagementId,
  type EngagementManifest,
  type InitReport,
  type IsmVersion,
  type KeyStorePort,
  type ModelEndpointUrl,
  ok,
  type Result,
} from "@aa/core";
import {
  auditKeyPinEntryName,
  createAuditSigningKey,
  createEngagementKeys,
  kekEntryName,
  type NewEngagementKeys,
  sha256Of,
} from "@aa/crypto";
import {
  ENGAGEMENT_TABLE,
  type EngagementPaths,
  type EngagementStore,
  engagementPaths,
  openStore,
  removeEngagementFolder,
  writeManifest,
} from "@aa/store";
import { manifestText } from "#src/engagement/manifest.ts";
import { pinAuditKey } from "#src/engagement/pin.ts";
import { type PreparedConfig, recordConfig, type UndoKey, warnHosted } from "#src/model/record.ts";

/** Everything the `aa init` wizard collects (FR-1). */
export interface InitAnswers {
  readonly name: string;
  readonly classification: Classification;
  readonly ismVersion: IsmVersion;
  readonly endpoint: ModelEndpointUrl;
  /** The endpoint is plain http to a LAN host, which `--insecure-lan` allowed; that is audited. */
  readonly insecureLan: boolean;
  /** The chat model chosen at init, checked; null keeps the local server (`endpoint`). */
  readonly model: PreparedConfig | null;
  readonly passphrase: string;
  readonly recovery: boolean;
}

export interface CreateDeps {
  readonly keyStore: KeyStorePort;
  readonly clock: ClockPort;
  /** Where the hosted-provider warning goes, once the engagement exists. */
  readonly warn: (line: string) => void;
}

/** What a failed init has to undo: the store it opened, the API key it stored. */
interface Opened {
  store?: EngagementStore;
  undoKey?: UndoKey;
}

interface Built {
  readonly publicKey: Uint8Array<ArrayBuffer>;
  readonly pinned: boolean;
}

/**
 * The engagement's files, in an order that makes it exist only once all are in place: the audit
 * log is started first (its creation entry and first seal; the engagement row must not exist
 * yet), then the row, then the chosen model (if any), then the session's lock is recorded, the
 * store closed, the public key pinned, and `engagement.toml` written last.
 */
async function build(
  answers: InitAnswers,
  keys: NewEngagementKeys,
  paths: EngagementPaths,
  dataRoot: string,
  deps: CreateDeps,
  opened: Opened,
): Promise<Result<Built>> {
  const { session } = keys;
  const id = session.engagementId;
  const root = session.rootKey();
  if (!root.ok) return root;
  const signing = await createAuditSigningKey(root.value, id);
  if (!signing.ok) return signing;
  const store = await openStore(dataRoot, session);
  if (!store.ok) return store;
  opened.store = store.value;
  const { name, classification, ismVersion, endpoint, insecureLan } = answers;
  const log = await createAuditLog({
    store: store.value,
    session,
    signingKey: signing.value.record,
    clock: deps.clock,
    actor: "assessor",
    genesis: {
      action: "engagement.created",
      payload: { name, classification, ismVersion, endpoint, insecureLan },
    },
  });
  if (!log.ok) return log;
  const createdAt = deps.clock.now().toString();
  const row = { id, name, classification, ismVersion, createdAt };
  const inserted = await store.value.insert(ENGAGEMENT_TABLE, row);
  if (!inserted.ok) return inserted;
  if (answers.model !== null) {
    const recorded = await recordConfig(answers.model, log.value, deps.keyStore);
    if (!recorded.ok) return recorded;
    opened.undoKey = recorded.value;
  }
  const lockEvent = lockedEvent(store.value, "exit");
  if (!lockEvent.ok) return lockEvent;
  const locked = await log.value.append("system", lockEvent.value);
  if (!locked.ok) return locked;
  const closed = await store.value.close();
  if (!closed.ok) return closed;
  const { publicKey } = signing.value.signer;
  const pinned = await pinAuditKey(deps.keyStore, id, publicKey);
  if (!pinned.ok) return pinned;
  const manifest: EngagementManifest = {
    formatVersion: ENGAGEMENT_MANIFEST_FORMAT_VERSION,
    id,
    createdAt,
    classification,
    ismVersion,
    endpoint,
    keys: keys.wraps,
    auditKey: signing.value.record,
  };
  const written = await writeManifest(paths, manifestText(manifest));
  return written.ok ? ok({ publicKey, pinned: pinned.value }) : written;
}

/**
 * Undoes a failed init: closes the store if it was opened, removes the folder, deletes the KEK
 * and the pin from the keychain and puts back any API key it replaced, so no half-made engagement
 * or orphan secret is left (#93, #122). Its own failures are not reported: the error that stopped
 * init is.
 */
async function cleanUp(
  id: EngagementId,
  paths: EngagementPaths,
  keyStore: KeyStorePort,
  opened: Opened,
): Promise<void> {
  await opened.store?.close();
  await opened.undoKey?.();
  await removeEngagementFolder(paths);
  await keyStore.delete(kekEntryName(id));
  await keyStore.delete(auditKeyPinEntryName(id));
}

/**
 * `aa init` (FR-1): creates an engagement from the wizard's answers. The data key is made and
 * wrapped (keychain, passphrase, recovery), the audit log is started with the engagement's
 * creation and its first seal, the engagement row is stored, and `engagement.toml` is written
 * last, holding the wraps and the audit signing key record. Until then the engagement does not
 * exist: any failure removes the folder and the keychain entries. The session is locked before
 * this returns, whatever happened.
 */
export async function createEngagement(
  dataRoot: string,
  answers: InitAnswers,
  deps: CreateDeps,
): Promise<Result<InitReport>> {
  const id = EngagementId.generate();
  const paths = engagementPaths(dataRoot, id);
  if (!paths.ok) return paths;
  const keys = await createEngagementKeys(
    { engagementId: id, passphrase: answers.passphrase, recovery: answers.recovery },
    { keyStore: deps.keyStore },
  );
  if (!keys.ok) return keys;
  const opened: Opened = {};
  try {
    const built = await build(answers, keys.value, paths.value, dataRoot, deps, opened);
    if (!built.ok) {
      await cleanUp(id, paths.value, deps.keyStore, opened);
      return built;
    }
    if (answers.model !== null) warnHosted(answers.model, deps.warn);
    const { publicKey, pinned } = built.value;
    return ok({
      engagementId: id,
      path: paths.value.root,
      keychain: keys.value.wraps.keychain !== undefined,
      auditPublicKey: publicKey.toBase64(),
      auditKeyFingerprint: sha256Of(publicKey).toHex(),
      auditKeyPinned: pinned,
      recoveryCode: keys.value.recoveryCode ?? null,
    });
  } finally {
    keys.value.session.lock();
  }
}
