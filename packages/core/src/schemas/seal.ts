import { z } from "zod";
import { EngagementId, EvidenceFileId } from "#src/ids.ts";
import { AuditPublicKey, AuditSignature } from "#src/schemas/audit.ts";
import { AuditVerifyReport } from "#src/schemas/audit-verify.ts";
import { Count, IsoInstant, Sha256Hex } from "#src/schemas/records.ts";
import { isPlainRelativePath } from "#src/sha256sums.ts";

/**
 * `aa seal` (FR-36; BUILD-SPEC, Runtime rules): a sealed pack is a new folder the assessor names,
 * holding the engagement's exports, its audit trail and `manifest.json`, which the engagement's
 * audit key signs. The manifest lists every evidence file's SHA-256 and every file of the pack
 * with its SHA-256, so `aa seal verify` can check the pack offline with only the public key, and
 * any changed, missing or added file is found.
 */

export const SEAL_MANIFEST_FORMAT_VERSION = 1;

/** The signed manifest's name, at the top of a sealed pack. */
export const SEAL_MANIFEST_FILE = "manifest.json";

/** A file's path inside a sealed pack: relative, `/`-separated, with no `.` or `..` parts. */
export const SealedPath = z
  .string()
  .max(1024)
  .refine(isPlainRelativePath, "must be a plain relative path");

/** One file of the pack, as written. */
export const SealedFile = z.strictObject({ path: SealedPath, sha256: Sha256Hex, sizeBytes: Count });
export type SealedFile = z.infer<typeof SealedFile>;

/** One evidence file, as ingest recorded it and its encrypted copy verified at sealing. */
export const SealedEvidence = z.strictObject({
  fileId: EvidenceFileId,
  sha256: Sha256Hex,
  sizeBytes: Count,
});
export type SealedEvidence = z.infer<typeof SealedEvidence>;

const unique = <T>(items: readonly T[], key: (item: T) => string) =>
  new Set(items.map(key)).size === items.length;

/** `manifest.json` of a sealed pack. */
export const SealManifest = z.strictObject({
  formatVersion: z.literal(SEAL_MANIFEST_FORMAT_VERSION),
  engagementId: EngagementId,
  sealedAt: IsoInstant,
  /** The audit log's signed head when the pack was sealed; the pack's trail ends there. */
  audit: z.strictObject({ entries: Count.positive(), head: Sha256Hex }),
  evidence: z
    .array(SealedEvidence)
    .refine((files) => unique(files, (file) => file.fileId), "evidence files must be unique"),
  files: z
    .array(SealedFile)
    .refine((files) => unique(files, (file) => file.path), "file paths must be unique"),
  publicKey: AuditPublicKey,
  signature: AuditSignature,
});
export type SealManifest = z.infer<typeof SealManifest>;

/** `aa seal --json`: what was sealed. Never a path: the assessor chose where it went. */
export const SealReport = z.strictObject({
  engagementId: EngagementId,
  sealedAt: IsoInstant,
  evidence: Count,
  exports: Count,
  auditEntries: Count.positive(),
  auditHead: Sha256Hex,
  /** SHA-256 of `manifest.json` as written, also in the `engagement.sealed` audit entry. */
  manifestSha256: Sha256Hex,
  publicKeyFingerprint: Sha256Hex,
});
export type SealReport = z.infer<typeof SealReport>;

/** What `aa seal verify` found wrong, first problem only. */
export const SealProblemKind = z.enum([
  "manifest_missing",
  "manifest_malformed",
  /** The manifest's public key is not the one given to check against. */
  "public_key_mismatch",
  "signature_invalid",
  /** A file the manifest lists is not in the pack. */
  "file_missing",
  /** A file's content is not what the manifest lists. */
  "file_changed",
  /** The pack holds a file the manifest does not list (or something that is not a file). */
  "file_unlisted",
]);
export type SealProblemKind = z.infer<typeof SealProblemKind>;

/** `aa seal verify --json`; `status` as `aa audit verify` gives it. */
export const SealVerifyReport = z.strictObject({
  status: AuditVerifyReport.shape.status,
  /** Read from the manifest once its signature verified. */
  engagementId: EngagementId.nullable(),
  sealedAt: IsoInstant.nullable(),
  files: Count,
  evidence: Count,
  auditEntries: Count.nullable(),
  publicKeyFingerprint: Sha256Hex.nullable(),
  pinned: z.boolean(),
  problem: z.strictObject({ kind: SealProblemKind, path: SealedPath.nullable() }).nullable(),
});
export type SealVerifyReport = z.infer<typeof SealVerifyReport>;

/** `aa audit export --json`: how many entries were written and the signed head they end in. */
export const AuditExportReport = z.strictObject({
  engagementId: EngagementId,
  entries: Count.positive(),
  head: Sha256Hex,
});
export type AuditExportReport = z.infer<typeof AuditExportReport>;
