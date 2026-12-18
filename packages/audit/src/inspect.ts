import {
  type AuditProblemKind,
  type AuditVerifyReport,
  type EngagementId,
  type ExpectedHead,
  ok,
  type Result,
} from "@aa/core";
import { sha256Of } from "@aa/crypto";
import type { SealedRow } from "@aa/store";
import { type ChainCheck, checkChain } from "#src/chain.ts";
import { checkSeal } from "#src/seal.ts";

/** What checking a stored log found: the report, and the chain check it came from. */
export interface Inspection {
  readonly report: AuditVerifyReport;
  readonly chain: ChainCheck;
}

/**
 * Checks a stored log against its seal, with no key but the public key (BUILD-SPEC P1-T5): first
 * the seal (its form, its engagement, its key, its signature), then the chain (chain.ts), then the
 * two together: the signed head must be the hash of the entry it counts, no signed entry may be
 * missing (truncation) and no entry may follow the signed head (a crashed append, or an older
 * seal put back). Last, when a head recorded outside the data folder is `expected` (issue #100),
 * the signed log must reach it: at least that many signed entries, and that hash at that place.
 * An older database and its seal put back pass every other check, so only this catches them.
 * The first problem found is reported. With no public key pinned, a log that passes is only
 * `consistent`: its seal was checked with the seal's own key.
 */
export async function inspect(
  engagementId: EngagementId,
  rows: readonly SealedRow[],
  seal: string | null,
  pinned: Uint8Array | undefined,
  expected?: ExpectedHead,
): Promise<Inspection> {
  const sealed = await checkSeal(seal, engagementId, pinned);
  const chain = checkChain(engagementId, rows);
  const signed = sealed.ok ? sealed.seal : null;
  const problem = ((): { kind: AuditProblemKind; seq: number | null } | null => {
    if (!sealed.ok) return { kind: sealed.kind, seq: null };
    if (!chain.ok) return chain.problem;
    const { entries, head } = sealed.seal;
    if (entries > rows.length) return { kind: "truncated", seq: rows.length };
    if (chain.hashes[entries - 1]?.toHex() !== head)
      return { kind: "head_mismatch", seq: entries - 1 };
    if (rows.length > entries) return { kind: "unsigned_entries", seq: entries };
    if (expected === undefined) return null;
    if (entries < expected.entries) return { kind: "rolled_back", seq: entries };
    const at = expected.entries - 1;
    return chain.hashes[at]?.toHex() === expected.head ? null : { kind: "rolled_back", seq: at };
  })();
  const report: AuditVerifyReport = {
    engagementId,
    status: problem !== null ? "tampered" : pinned !== undefined ? "intact" : "consistent",
    entries: rows.length,
    signedEntries: signed?.entries ?? null,
    head: signed?.head ?? null,
    signedAt: signed?.at ?? null,
    publicKeyFingerprint: sealed.ok ? sha256Of(sealed.publicKey).toHex() : null,
    pinned: pinned !== undefined,
    problem,
  };
  return { report, chain };
}

/** The seal file's text for `inspect`: a file too large to be a seal reads as empty, so malformed. */
export function sealTextOf(read: Result<string | null>): Result<string | null> {
  if (read.ok) return read;
  return read.error.code === "SECURITY_TAMPER_DETECTED" ? ok("") : read;
}
