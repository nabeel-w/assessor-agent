import { chmod, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { aaError, BlobId, EngagementId, err, fromPromise, ok, type Result } from "@aa/core";
import { ioError } from "#src/io-error.ts";

/**
 * The engagement folder (BUILD-SPEC, Architecture, Engagement folder layout):
 *
 *   <data-root>/engagements/<engagement-id>/
 *     engagement.toml          plaintext metadata only (written by `aa init`)
 *     engagement.toml.destroying   the manifest set aside by `aa destroy` before it is shredded
 *     db.sqlite (-wal, -shm)   rows with encrypted columns
 *     evidence/<blob-id>.enc   encrypted evidence copies
 *     exports/                 encrypted until `aa export --out`
 *     audit/seal.json          latest signed chain head
 *     tmp/<id>.enc             encrypted temp files from `tempFile()`, removed on open and close
 */
export interface EngagementPaths {
  readonly root: string;
  readonly manifest: string;
  /** Where `aa destroy` moves the manifest before shredding it, so a re-run can tell. */
  readonly destroying: string;
  readonly database: string;
  readonly evidence: string;
  readonly exports: string;
  readonly audit: string;
  readonly seal: string;
  readonly temp: string;
}

/**
 * Folders and files are private to the user (BUILD-SPEC, Build rules). On POSIX the modes are set
 * on every open, so a folder or file made wider by someone else is narrowed again. Windows ignores
 * modes: there the ACL is inherited from the data root's parent, which is the user's profile only
 * if P1-T6 places the data root under `%LOCALAPPDATA%`.
 */
export const FOLDER_MODE = 0o700;
export const FILE_MODE = 0o600;
const POSIX = process.platform !== "win32";

/** Sets `mode` on each path that exists (POSIX only); a missing path is skipped. */
export async function restrictModes(mode: number, paths: readonly string[]): Promise<void> {
  if (!POSIX) return;
  await Promise.all(
    paths.map((path) =>
      chmod(path, mode).catch((cause: unknown) => {
        if ((cause as { code?: unknown } | null)?.code !== "ENOENT") throw cause;
      }),
    ),
  );
}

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
    destroying: join(root, "engagement.toml.destroying"),
    database: join(root, "db.sqlite"),
    evidence: join(root, "evidence"),
    exports: join(root, "exports"),
    audit,
    seal: join(audit, "seal.json"),
    temp: join(root, "tmp"),
  });
}

/**
 * `<data-root>/destroyed/<engagement-id>.json`: the signed record `aa destroy` keeps, outside the
 * engagement folder (BUILD-SPEC, Runtime rules).
 */
export function destructionRecordPath(dataRoot: string, engagementId: string): Result<string> {
  if (!EngagementId.safeParse(engagementId).success) return err(BAD_ENGAGEMENT_ID);
  return ok(join(dataRoot, "destroyed", `${engagementId}.json`));
}

/** `evidence/<blob-id>.enc`; the blob id is checked before it becomes a path or a key label. */
export function evidencePath(paths: EngagementPaths, blobId: string): Result<string> {
  if (!BlobId.safeParse(blobId).success) return err(BAD_BLOB_ID);
  return ok(join(paths.evidence, `${blobId}.enc`));
}

/** Creates any missing folder of the layout and sets every one to 0700, existing ones included. */
export async function ensureFolders(paths: EngagementPaths): Promise<Result<void>> {
  const folders = [paths.root, paths.evidence, paths.exports, paths.audit, paths.temp];
  const made = await fromPromise(
    Promise.all(
      folders.map((folder) => mkdir(folder, { recursive: true, mode: FOLDER_MODE })),
    ).then(() => restrictModes(FOLDER_MODE, folders)),
    mkdirFailed,
  );
  return made.ok ? ok(undefined) : made;
}
