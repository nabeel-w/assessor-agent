import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  type AuditLog,
  auditTrailJsonl,
  readAuditTrail,
  sealManifestText,
  signSealManifest,
} from "@aa/audit";
import {
  aaError,
  type ClockPort,
  err,
  ok,
  type Result,
  SEAL_MANIFEST_FILE,
  type SealedEvidence,
  type SealedFile,
  type SealReport,
} from "@aa/core";
import { type AuditSigner, sha256Of } from "@aa/crypto";
import { type EngagementStore, EVIDENCE_FILES_TABLE } from "@aa/store";
import {
  listFolder,
  makeNewFolder,
  packPath,
  readFileBytes,
  writeNewFile,
  writePackFile,
} from "#src/files.ts";

/**
 * `aa seal` (FR-36; BUILD-SPEC, Runtime rules): freezes what the engagement holds into a sealed
 * pack, a new folder the assessor names:
 *
 *   manifest.json         signed with the audit key: evidence hashes, audit head, every file below
 *   audit/entries.jsonl   the audit trail, decrypted, up to the signed head
 *   exports/<path>        each file of the engagement's `exports/` folder, as it is stored there
 *
 * The exports are copied byte for byte: their format belongs to the export tasks (P6-T1, P6-T2),
 * so the seal covers whatever files `exports/` holds. Every evidence copy is decrypted and checked
 * against its recorded SHA-256 first, so the manifest never vouches for a copy that changed.
 */

/** Where the decrypted audit trail goes in a pack. */
export const PACK_AUDIT_TRAIL = "audit/entries.jsonl";
/** The folder of a pack that holds the engagement's exports. */
export const PACK_EXPORTS = "exports";

export interface SealInput {
  readonly store: EngagementStore;
  readonly log: AuditLog;
  /** The engagement's audit signing key, opened under DK. */
  readonly signer: AuditSigner;
  readonly clock: ClockPort;
  /** A new folder for the pack; its parent must exist. */
  readonly out: string;
}

const NOT_A_FILE = aaError(
  "SECURITY_REFUSED",
  "The engagement's exports folder holds something that is not a regular file",
);
const NO_EXPORTS = aaError("INTERNAL_IO", "The engagement's exports folder is missing");

/** Every evidence file's id, SHA-256 and size, each encrypted copy verified against its hash. */
async function sealedEvidence(store: EngagementStore): Promise<Result<SealedEvidence[]>> {
  const fields = ["id", "blobId", "sha256", "sizeBytes"] as const;
  const files = await store.listFields(EVIDENCE_FILES_TABLE, fields);
  if (!files.ok) return files;
  for (const file of files.value) {
    const read = await store.readEvidence(file, () => undefined);
    if (!read.ok) return read;
  }
  return ok(
    files.value.map((file) => ({
      fileId: file.id,
      sha256: file.sha256,
      sizeBytes: file.sizeBytes,
    })),
  );
}

/** Writes the trail and a copy of each export into the pack; their manifest lines, by path. */
async function writeContents(
  store: EngagementStore,
  out: string,
  trail: string,
): Promise<Result<SealedFile[]>> {
  const exports = await listFolder(store.paths.exports, NO_EXPORTS);
  if (!exports.ok) return exports;
  if (exports.value.other.length > 0) return err(NOT_A_FILE);
  const files: SealedFile[] = [];
  const written = await writePackFile(out, PACK_AUDIT_TRAIL, new TextEncoder().encode(trail));
  if (!written.ok) return written;
  files.push(written.value);
  for (const path of exports.value.files) {
    const bytes = await readFileBytes(packPath(store.paths.exports, path));
    if (!bytes.ok) return bytes;
    const copied = await writePackFile(out, `${PACK_EXPORTS}/${path}`, bytes.value);
    if (!copied.ok) return copied;
    files.push(copied.value);
  }
  return ok(files.toSorted((a, b) => (a.path < b.path ? -1 : 1)));
}

/** Writes the pack into `out`, made new, and records `engagement.sealed`; the report. */
async function writePack(
  input: SealInput,
  evidence: SealedEvidence[],
): Promise<Result<SealReport>> {
  const { store, signer, out } = input;
  const trail = await readAuditTrail(store, signer.publicKey);
  if (!trail.ok) return trail;
  const files = await writeContents(store, out, auditTrailJsonl(trail.value.entries));
  if (!files.ok) return files;
  const sealedAt = input.clock.now().toString();
  const manifest = await signSealManifest(signer, {
    engagementId: store.engagementId,
    sealedAt,
    audit: trail.value.head,
    evidence,
    files: files.value,
  });
  if (!manifest.ok) return manifest;
  const text = sealManifestText(manifest.value);
  const written = await writeNewFile(join(out, SEAL_MANIFEST_FILE), text);
  if (!written.ok) return written;
  const manifestSha256 = sha256Of(new TextEncoder().encode(text)).toHex();
  const audited = await input.log.append("assessor", {
    action: "engagement.sealed",
    payload: {
      evidence: evidence.length,
      files: files.value.length,
      auditEntries: trail.value.head.entries,
      manifestSha256,
    },
  });
  if (!audited.ok) return audited;
  return ok({
    engagementId: store.engagementId,
    sealedAt,
    evidence: evidence.length,
    exports: files.value.length - 1,
    auditEntries: trail.value.head.entries,
    auditHead: trail.value.head.head,
    manifestSha256,
    publicKeyFingerprint: sha256Of(signer.publicKey).toHex(),
  });
}

/**
 * Seals the open engagement into a new pack at `input.out`. Nothing is written until every
 * evidence copy verified; if any later step fails, the half-written folder is removed, so a pack
 * that exists is whole and its writing is in the audit trail.
 */
export async function sealEngagement(input: SealInput): Promise<Result<SealReport>> {
  const evidence = await sealedEvidence(input.store);
  if (!evidence.ok) return evidence;
  const made = await makeNewFolder(input.out);
  if (!made.ok) return made;
  const sealed = await writePack(input, evidence.value);
  if (!sealed.ok) await rm(input.out, { recursive: true, force: true }).catch(() => undefined);
  return sealed;
}
