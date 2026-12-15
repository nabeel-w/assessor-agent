import {
  type AuditActor,
  type AuditEntry,
  AuditEntryId,
  AuditEvent,
  type AuditSigningKeyRecord,
  aaError,
  type ClockPort,
  err,
  GENESIS_AUDIT_ACTION,
  ok,
  type Result,
  redactSecretsDeep,
  systemClock,
} from "@aa/core";
import { type AuditSigner, type EngagementSession, openAuditSigningKey } from "@aa/crypto";
import { AUDIT_TABLE, type EngagementStore, type SealedRow } from "@aa/store";
import { entryHash, genesisHash } from "#src/chain.ts";
import { inspect, sealTextOf } from "#src/inspect.ts";
import { sealText, signSeal } from "#src/seal.ts";

/** The signed head after an append: how many entries the chain holds and its newest hash. */
export interface AuditHead {
  readonly entries: number;
  readonly head: string;
}

/** An engagement's audit log, open for appending while the engagement is unlocked. */
export interface AuditLog {
  /**
   * Appends one event (secret-shaped text redacted, then checked against its schema), seals its
   * payload through the store, links it to the chain and signs the new head into
   * `audit/seal.json`. Appends run one at a time, in call order.
   */
  append(actor: AuditActor, event: AuditEvent): Promise<Result<AuditHead>>;
}

export interface OpenAuditLogInput {
  readonly store: EngagementStore;
  readonly session: EngagementSession;
  /** The audit signing key record from `engagement.toml`. */
  readonly signingKey: AuditSigningKeyRecord;
  readonly clock?: ClockPort;
}

const OTHER_STORE = aaError("USER_INVALID_ARGUMENT", "The store is another engagement's");
const BAD_EVENT = aaError("USER_INVALID_ARGUMENT", "The audit event does not match its schema");
const NOT_GENESIS = aaError(
  "USER_INVALID_ARGUMENT",
  "An engagement's audit log must start with its creation",
);
const TAMPERED = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The audit log failed verification; run `aa audit verify` for details",
);
const MALFORMED_ROW = aaError("SECURITY_TAMPER_DETECTED", "A stored audit entry is malformed");
const LOCKED = aaError("USER_ENGAGEMENT_LOCKED", "The engagement is locked");

/**
 * Authenticates entries after the signed head with the data key: the store opens each one's
 * sealed payload, which is bound to its row id and to every clear column (sequence number and
 * chain link included), so only rows this engagement wrote pass.
 */
async function authenticate(store: EngagementStore, rows: readonly SealedRow[]) {
  for (const row of rows) {
    const entry = await store.get(AUDIT_TABLE, String(row.id));
    if (!entry.ok) return entry;
    if (entry.value === null) return err(MALFORMED_ROW);
  }
  return ok(undefined);
}

/** Where the chain stands: its length and newest hash, as checked when the log was opened. */
interface ChainState {
  entries: number;
  head: Uint8Array<ArrayBuffer>;
}

/**
 * The chain as stored, checked against the seal with the signer's public key pinned. Entries
 * after the signed head (an append that crashed before its seal was written, or a seal that is
 * missing) are authenticated with DK and counted in `unsigned`; any other problem is refused.
 */
async function loadChain(store: EngagementStore, signer: AuditSigner) {
  const rows = store.sealedRows(AUDIT_TABLE, "seq");
  if (!rows.ok) return rows;
  const seal = sealTextOf(await store.readSeal());
  if (!seal.ok) return seal;
  const { report, chain } = await inspect(
    store.engagementId,
    rows.value,
    seal.value,
    signer.publicKey,
  );
  const kind = report.problem?.kind;
  const recoverable = kind === undefined || kind === "unsigned_entries" || kind === "seal_missing";
  if (!recoverable || !chain.ok) return err(TAMPERED);
  const signed = report.signedEntries ?? 0;
  const tail = await authenticate(store, rows.value.slice(signed));
  if (!tail.ok) return tail;
  const state: ChainState = {
    entries: rows.value.length,
    head: chain.hashes.at(-1) ?? genesisHash(store.engagementId),
  };
  return ok({ state, unsigned: rows.value.length - signed });
}

/**
 * Opens an engagement's audit log for appending: opens the signing key from its record under DK,
 * checks the stored chain against `audit/seal.json` (a tampered log is SECURITY_TAMPER_DETECTED)
 * and signs again over entries left unsigned by a crash, recording an `audit.resealed` event.
 * The signing key is dropped when the session locks; appends are then USER_ENGAGEMENT_LOCKED.
 */
export async function openAuditLog(input: OpenAuditLogInput): Promise<Result<AuditLog>> {
  const { store, session } = input;
  const clock = input.clock ?? systemClock;
  if (store.engagementId !== session.engagementId) return err(OTHER_STORE);
  const root = session.rootKey();
  if (!root.ok) return root;
  const opened = await openAuditSigningKey(root.value, session.engagementId, input.signingKey);
  if (!opened.ok) return opened;
  const loaded = await loadChain(store, opened.value);
  if (!loaded.ok) return loaded;
  const { state, unsigned } = loaded.value;
  let signer: AuditSigner | undefined = opened.value;
  session.onLock(() => {
    signer = undefined;
  });

  const appendNow = async (actor: AuditActor, event: AuditEvent): Promise<Result<AuditHead>> => {
    if (signer === undefined) return err(LOCKED);
    const parsed = AuditEvent.safeParse(redactSecretsDeep(event));
    if (!parsed.success) return err(BAD_EVENT);
    if (state.entries === 0 && parsed.data.action !== GENESIS_AUDIT_ACTION) return err(NOT_GENESIS);
    const at = clock.now().toString();
    const entry: AuditEntry = {
      id: AuditEntryId.generate(),
      seq: state.entries,
      prevHash: state.head.toHex(),
      at,
      actor,
      ...parsed.data,
    };
    const row = await store.insert(AUDIT_TABLE, entry);
    if (!row.ok) return row;
    const hash = entryHash(store.engagementId, row.value);
    if (hash === null) return err(MALFORMED_ROW);
    state.entries += 1;
    state.head = hash;
    // Locked while the row was written: the entry stays unsigned until the next open signs it.
    const key = signer;
    if (key === undefined) return err(LOCKED);
    const head = { entries: state.entries, head: hash.toHex() };
    const seal = await signSeal(key, { engagementId: store.engagementId, ...head, at });
    if (!seal.ok) return seal;
    const written = await store.writeSeal(sealText(seal.value));
    return written.ok ? ok(head) : written;
  };

  let queue: Promise<unknown> = Promise.resolve();
  const log: AuditLog = {
    append(actor, event) {
      const next = queue.then(() => appendNow(actor, event));
      queue = next.catch(() => undefined);
      return next;
    },
  };
  if (unsigned > 0) {
    const resealed = await log.append("system", {
      action: "audit.resealed",
      payload: { entries: unsigned },
    });
    if (!resealed.ok) return resealed;
  }
  return ok(log);
}
