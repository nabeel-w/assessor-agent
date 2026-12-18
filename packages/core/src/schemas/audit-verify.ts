import { z } from "zod";
import { aaError } from "#src/errors.ts";
import { EngagementId } from "#src/ids.ts";
import { err, ok, type Result } from "#src/result.ts";
import { Count, IsoInstant, Sha256Hex } from "#src/schemas/records.ts";

/** What `aa audit verify` found wrong, first problem only. */
export const AuditProblemKind = z.enum([
  /**
   * No `audit/seal.json`, though the engagement exists. Never recovered: `aa init` writes the
   * first seal before the engagement counts as created, so a missing seal is tampering.
   */
  "seal_missing",
  "seal_malformed",
  "seal_other_engagement",
  /** The seal's public key is not the one given to check against. */
  "public_key_mismatch",
  "signature_invalid",
  /** A stored row's clear fields are not a valid entry header, or a sealed column is not bytes. */
  "entry_malformed",
  /** A sequence number is missing, repeated or out of place: an entry deleted or moved. */
  "sequence_gap",
  /** An entry does not link to the one before it: an entry edited, moved or replayed. */
  "chain_broken",
  /** The last signed entry does not hash to the signed head: an entry edited. */
  "head_mismatch",
  /** Fewer entries than the seal signed: entries deleted from the end. */
  "truncated",
  /**
   * Entries after the signed head: a crashed append or an older seal put back. The next unlock
   * signs at most one such entry, plus the `audit.resealed` entries of a crashed recovery.
   */
  "unsigned_entries",
  /**
   * The log does not reach the head recorded outside the data folder (`--expect-head`): it has
   * fewer signed entries than were recorded, or another entry at that place. An older database
   * and its seal were put back (a rollback), or the history was rewritten.
   */
  "rolled_back",
]);
export type AuditProblemKind = z.infer<typeof AuditProblemKind>;

/** `aa audit verify --json` (BUILD-SPEC Appendix B: one schema per command in core). */
export const AuditVerifyReport = z.strictObject({
  engagementId: EngagementId,
  /**
   * `intact`: every check passed against the public key given. `consistent`: every check passed,
   * but no public key was given, so the seal was checked with its own key; that proves the log is
   * self-consistent, not who signed it (anyone with file access could write and sign a new log).
   * `tampered`: a check failed; `problem` says which.
   */
  status: z.enum(["intact", "consistent", "tampered"]),
  /** Entries found in the database. */
  entries: Count,
  /** Entries the seal signed, once its signature verified. */
  signedEntries: Count.nullable(),
  /** The signed head hash, once its signature verified. */
  head: Sha256Hex.nullable(),
  signedAt: IsoInstant.nullable(),
  /** SHA-256 of the public key that verified the seal, to compare with a recorded copy. */
  publicKeyFingerprint: Sha256Hex.nullable(),
  /** True when the caller gave the public key; false when the seal's own key was used. */
  pinned: z.boolean(),
  problem: z.strictObject({ kind: AuditProblemKind, seq: Count.nullable() }).nullable(),
});
export type AuditVerifyReport = z.infer<typeof AuditVerifyReport>;

/**
 * A signed head recorded outside the data folder (issue #100): the entry count and the head hash
 * that `aa audit verify` printed, or that a sealed pack's manifest holds (`audit.entries`,
 * `audit.head`). Written `<entries>:<hash>`.
 */
export const ExpectedHead = z.strictObject({ entries: Count.min(1), head: Sha256Hex });
export type ExpectedHead = z.infer<typeof ExpectedHead>;

const BAD_EXPECTED_HEAD = aaError(
  "USER_INVALID_ARGUMENT",
  "--expect-head must be <entries>:<hash>: the entry count and the 64-character head hash",
);

/** Parses `<entries>:<hash>`, as `aa audit verify` prints it. */
export function parseExpectedHead(text: string): Result<ExpectedHead> {
  const match = /^([1-9][0-9]{0,15}):([0-9a-f]{64})$/.exec(text.trim());
  if (match === null) return err(BAD_EXPECTED_HEAD);
  const parsed = ExpectedHead.safeParse({ entries: Number(match[1]), head: match[2] });
  return parsed.success ? ok(parsed.data) : err(BAD_EXPECTED_HEAD);
}

/** The text form of a head, `<entries>:<hash>`, for the assessor to record. */
export const expectedHeadText = (head: ExpectedHead): string => `${head.entries}:${head.head}`;
