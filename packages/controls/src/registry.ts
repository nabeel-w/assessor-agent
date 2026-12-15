import type { AssetReader } from "@aa/assets";
import { aaError, err, IsmVersion, ok, type Result } from "@aa/core";
import { malformed } from "#src/errors.ts";
import { compareIsmVersions } from "#src/versions.ts";

const ISM_PREFIX = "ism/";
const MANIFEST = "snapshot.json";

/** The asset key of a file in one snapshot's folder. */
export const snapshotKey = (version: IsmVersion, file: string): string =>
  `${ISM_PREFIX}${version}/${file}`;

/** The asset key of a release's `snapshot.json` manifest. */
export const manifestKey = (version: IsmVersion): string => snapshotKey(version, MANIFEST);

/** Every ISM release bundled in `assets`, oldest first: each folder under `ism/` with a manifest. */
export function bundledVersions(assets: AssetReader): Result<IsmVersion[]> {
  const versions: IsmVersion[] = [];
  for (const key of assets.list(ISM_PREFIX)) {
    const [folder, file, ...rest] = key.slice(ISM_PREFIX.length).split("/");
    if (file !== MANIFEST || rest.length > 0) continue;
    const version = IsmVersion.safeParse(folder);
    if (!version.success) return err(malformed("Bundled ISM snapshot folder is not a version"));
    versions.push(version.data);
  }
  return ok(versions.sort(compareIsmVersions));
}

/**
 * The release to use. An engagement's pinned release is used exactly or not at all: it is never
 * swapped for another one (PRD FR-3), and a pin this build lacks is a user error the assessor can
 * act on. With no pin, the newest bundled release is chosen; a build with no release at all is a
 * packaging fault, so an internal error (exit 3).
 */
export function selectVersion(
  available: readonly IsmVersion[],
  pinned: IsmVersion | undefined,
): Result<IsmVersion> {
  if (pinned !== undefined) {
    return available.includes(pinned)
      ? ok(pinned)
      : err(aaError("USER_NOT_FOUND", "The pinned ISM release is not bundled in this build"));
  }
  const newest = available.at(-1);
  return newest === undefined
    ? err(aaError("INTERNAL_IO", "No ISM release is bundled in this build"))
    : ok(newest);
}
