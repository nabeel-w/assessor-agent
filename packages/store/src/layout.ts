import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { aaError, BlobId, EngagementId, err, fromPromise, ok, type Result } from "@aa/core";
import { ioError } from "#src/io-error.ts";

/**
 * The engagement folder (BUILD-SPEC, Architecture, Engagement folder layout):
 *
 *   <data-root>/engagements/<engagement-id>/
 *     engagement.toml          plaintext metadata only (written by `aa init`)
 *     db.sqlite (-wal, -shm)   rows with encrypted columns
 *     evidence/<blob-id>.enc   encrypted evidence copies
 *     exports/                 encrypted until `aa export --out`
 *     audit/seal.json          latest signed chain head
 *     tmp/<id>.enc             encrypted temp files from `tempFile()`, removed on open and close
 */
export interface EngagementPaths {
  readonly root: string;
  readonly manifest: string;
  readonly database: string;
  readonly evidence: string;
  readonly exports: string;
  readonly audit: string;
  readonly seal: string;
  readonly temp: string;
}

/** Folders are private to the user (BUILD-SPEC, Build rules); Windows relies on the profile ACL. */
export const FOLDER_MODE = 0o700;
export const FILE_MODE = 0o600;

const BAD_ENGAGEMENT_ID = aaError("USER_INVALID_ARGUMENT", "Engagement id is invalid");
const BAD_BLOB_ID = aaError("USER_INVALID_ARGUMENT", "Evidence blob id is invalid");
const mkdirFailed = ioError("Creating the engagement folder failed");

/** The paths of one engagement's folder; the id is checked, so it cannot leave `engagements/`. */
export function engagementPaths(dataRoot: string, engagementId: string): Result<EngagementPaths> {
  if (!EngagementId.safeParse(engagementId).success) return err(BAD_ENGAGEMENT_ID);
  const root = join(dataRoot, "engagements", engagementId);
  const audit = join(root, "audit");
  return ok({
    root,
    manifest: join(root, "engagement.toml"),
    database: join(root, "db.sqlite"),
    evidence: join(root, "evidence"),
    exports: join(root, "exports"),
    audit,
    seal: join(audit, "seal.json"),
    temp: join(root, "tmp"),
  });
}

/** `evidence/<blob-id>.enc`; the blob id is checked before it becomes a path or a key label. */
export function evidencePath(paths: EngagementPaths, blobId: string): Result<string> {
  if (!BlobId.safeParse(blobId).success) return err(BAD_BLOB_ID);
  return ok(join(paths.evidence, `${blobId}.enc`));
}

/** Creates any missing folder of the layout, mode 0700. Existing folders are left as they are. */
export async function ensureFolders(paths: EngagementPaths): Promise<Result<void>> {
  const folders = [paths.root, paths.evidence, paths.exports, paths.audit, paths.temp];
  const made = await fromPromise(
    Promise.all(folders.map((folder) => mkdir(folder, { recursive: true, mode: FOLDER_MODE }))),
    mkdirFailed,
  );
  return made.ok ? ok(undefined) : made;
}
