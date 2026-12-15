import { AuditEvent, aaError, err, ok, type Result } from "@aa/core";
import type { AuditSigner } from "@aa/crypto";
import type { EngagementStore, SealedRow } from "@aa/store";
import { AUDIT_TABLE } from "@aa/store/audit";
import { inspect, sealTextOf } from "#src/inspect.ts";

/**
 * Opening an existing log: the stored chain is checked against `audit/seal.json` with the
 * signer's public key pinned, and the only thing ever recovered is what a crash of our own writer
 * can leave behind. The writer inserts an entry, then signs the new head; it never inserts a
 * second entry while the first is unsigned (log.ts). So a crash leaves at most one entry after
 * the signed head, and a recovery that crashed in turn adds only `audit.resealed` entries after
 * it. Anything else is tampering, a missing seal included: `aa init` writes the first seal before
 * the engagement counts as created (P1-T6), so a log with no seal was never ours to sign.
 */

const TAMPERED = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The audit log failed verification; run `aa audit verify` for details",
);
export const MALFORMED_ROW = aaError(
  "SECURITY_TAMPER_DETECTED",
  "A stored audit entry is malformed",
);

export const RESEALED_ACTION: "audit.resealed" = "audit.resealed" satisfies AuditEvent["action"];

/** Where the chain stands: its length and newest hash. */
export interface ChainState {
  entries: number;
  head: Uint8Array<ArrayBuffer>;
}

/** A checked log: where it stands, and the recovery event to append when its tail is unsigned. */
export interface LoadedChain {
  readonly state: ChainState;
  readonly recovery: Extract<AuditEvent, { action: typeof RESEALED_ACTION }> | null;
}

type Hashes = readonly Uint8Array<ArrayBuffer>[];

/** True if a reseal's payload says what it signed over: its unsigned entries, then the head. */
function resealAddsUp(entry: { seq: number; action: string; payload: unknown }, hashes: Hashes) {
  const event = AuditEvent.safeParse({ action: entry.action, payload: entry.payload });
  if (!event.success || event.data.action !== RESEALED_ACTION) return false;
  const { entries, signedEntries, signedHead } = event.data.payload;
  return signedEntries + entries === entry.seq && hashes[signedEntries - 1]?.toHex() === signedHead;
}

/**
 * Opens with the data key every entry after the signed head, and every `audit.resealed` entry:
 * the store opens each one's sealed payload, which is bound to its row id and to every clear
 * column (sequence number and chain link included), so only rows this engagement wrote pass. Each
 * reseal must add up: `signedEntries + entries` is its own sequence number and `signedHead` the
 * hash of the last entry it counts as signed, which catches a writer that recorded them wrong.
 */
async function checkEntries(
  store: EngagementStore,
  rows: readonly SealedRow[],
  signedEntries: number,
  hashes: Hashes,
): Promise<Result<void>> {
  for (const [seq, row] of rows.entries()) {
    const resealed = row.action === RESEALED_ACTION;
    if (seq < signedEntries && !resealed) continue;
    const entry = await store.get(AUDIT_TABLE, String(row.id));
    if (!entry.ok) return entry;
    if (entry.value === null) return err(MALFORMED_ROW);
    if (resealed && !resealAddsUp(entry.value, hashes)) return err(TAMPERED);
  }
  return ok(undefined);
}

/** At most one entry of any kind after the signed head, then only `audit.resealed` entries. */
const isCrashTail = (tail: readonly SealedRow[]): boolean =>
  tail.slice(1).every((row) => row.action === RESEALED_ACTION);

/** The stored log, checked; SECURITY_TAMPER_DETECTED for anything but a crash's unsigned tail. */
export async function loadChain(
  store: EngagementStore,
  signer: AuditSigner,
): Promise<Result<LoadedChain>> {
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
  if ((kind !== undefined && kind !== "unsigned_entries") || !chain.ok) return err(TAMPERED);
  const head = chain.hashes.at(-1);
  const { signedEntries, head: signedHead } = report;
  if (head === undefined || signedEntries === null || signedHead === null) return err(TAMPERED);
  const tail = rows.value.slice(signedEntries);
  if (!isCrashTail(tail)) return err(TAMPERED);
  const checked = await checkEntries(store, rows.value, signedEntries, chain.hashes);
  if (!checked.ok) return checked;
  const recovery =
    tail.length === 0
      ? null
      : {
          action: RESEALED_ACTION,
          payload: { entries: tail.length, signedEntries, signedHead },
        };
  return ok({ state: { entries: rows.value.length, head }, recovery });
}
