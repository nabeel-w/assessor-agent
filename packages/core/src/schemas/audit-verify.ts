import { z } from "zod";
import { EngagementId } from "#src/ids.ts";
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
