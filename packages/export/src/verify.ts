import { join } from "node:path";
import { checkSealManifest } from "@aa/audit";
import {
  aaError,
  ok,
  type Result,
  SEAL_MANIFEST_FILE,
  type SealedFile,
  type SealProblemKind,
  type SealVerifyReport,
} from "@aa/core";
import { sha256Of } from "@aa/crypto";
import { type FolderListing, hashFile, listFolder, packPath, readFileBytes } from "#src/files.ts";

/**
 * `aa seal verify` (FR-36): checks a sealed pack offline, with no engagement, no unlock and no
 * key but the public key. First the manifest (its form, its key, its signature), then every file:
 * each one the manifest lists must be there with the SHA-256 and size it lists, and nothing else
 * may be in the pack, so a changed, missing, renamed or added file is found. The first problem
 * found is reported. With no public key given, a pack that passes is only `consistent`.
 */

export interface PackVerifyOptions {
  /** The engagement's 32-byte audit public key from a trusted copy; without it, the manifest's. */
  readonly publicKey?: Uint8Array | undefined;
}

type Problem = { readonly kind: SealProblemKind; readonly path: string | null };

const NO_PACK = aaError("USER_NOT_FOUND", "There is no sealed pack at that path");
/** Far above any real manifest (about 150 bytes a file): a larger file is not one we wrote. */
const MAX_MANIFEST_BYTES = 64 * 1024 * 1024;

/** The first file that is not as the manifest lists it, or null when every file is. */
async function firstFileProblem(
  root: string,
  listed: readonly SealedFile[],
  found: FolderListing,
): Promise<Result<Problem | null>> {
  const odd = found.other[0];
  if (odd !== undefined) return ok({ kind: "file_unlisted", path: odd });
  const present = new Set(found.files);
  for (const file of listed) {
    if (!present.has(file.path)) return ok({ kind: "file_missing", path: file.path });
    const hashed = await hashFile(packPath(root, file.path));
    if (!hashed.ok) return hashed;
    const same = hashed.value.sha256 === file.sha256 && hashed.value.sizeBytes === file.sizeBytes;
    if (!same) return ok({ kind: "file_changed", path: file.path });
  }
  const names = new Set([SEAL_MANIFEST_FILE, ...listed.map((file) => file.path)]);
  const extra = found.files.find((path) => !names.has(path));
  return ok(extra === undefined ? null : { kind: "file_unlisted", path: extra });
}

/** The manifest's text, or null when it is too large to be one. */
async function manifestText(root: string): Promise<Result<string | null>> {
  const path = join(root, SEAL_MANIFEST_FILE);
  if (Bun.file(path).size > MAX_MANIFEST_BYTES) return ok(null);
  const bytes = await readFileBytes(path);
  return bytes.ok ? ok(new TextDecoder().decode(bytes.value)) : bytes;
}

/** Checks the pack in folder `root`; an error only when it cannot be read. */
export async function verifySealedPack(
  root: string,
  options: PackVerifyOptions = {},
): Promise<Result<SealVerifyReport>> {
  const pinned = options.publicKey;
  const report: SealVerifyReport = {
    status: "tampered",
    engagementId: null,
    sealedAt: null,
    files: 0,
    evidence: 0,
    auditEntries: null,
    publicKeyFingerprint: null,
    pinned: pinned !== undefined,
    problem: null,
  };
  const tampered = (kind: SealProblemKind) => ok({ ...report, problem: { kind, path: null } });
  const found = await listFolder(root, NO_PACK);
  if (!found.ok) return found;
  if (!found.value.files.includes(SEAL_MANIFEST_FILE)) return tampered("manifest_missing");
  const text = await manifestText(root);
  if (!text.ok) return text;
  if (text.value === null) return tampered("manifest_malformed");
  const checked = await checkSealManifest(text.value, pinned);
  if (!checked.ok) return tampered(checked.kind);
  const { manifest, publicKey } = checked;
  const problem = await firstFileProblem(root, manifest.files, found.value);
  if (!problem.ok) return problem;
  return ok({
    ...report,
    status: problem.value !== null ? "tampered" : pinned !== undefined ? "intact" : "consistent",
    engagementId: manifest.engagementId,
    sealedAt: manifest.sealedAt,
    files: manifest.files.length,
    evidence: manifest.evidence.length,
    auditEntries: manifest.audit.entries,
    publicKeyFingerprint: sha256Of(publicKey).toHex(),
    problem: problem.value,
  });
}
