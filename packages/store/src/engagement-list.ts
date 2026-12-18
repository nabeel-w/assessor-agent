import { access, readdir } from "node:fs/promises";
import { join } from "node:path";
import { EngagementId, fromPromise, ok, type Result } from "@aa/core";
import { ioError } from "#src/io-error.ts";
import { engagementPaths } from "#src/layout.ts";

const listFailed = ioError("The data folder's engagements could not be listed");

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

/**
 * The ids of the engagements under `<data-root>/engagements/` that have a manifest, sorted. A
 * folder whose name is not an engagement id, or with no `engagement.toml` (an engagement being
 * destroyed), is left out; a data root with no `engagements/` folder yet lists none.
 */
export async function listEngagementIds(dataRoot: string): Promise<Result<EngagementId[]>> {
  const folder = join(dataRoot, "engagements");
  if (!(await exists(folder))) return ok([]);
  const entries = await fromPromise(readdir(folder, { withFileTypes: true }), listFailed);
  if (!entries.ok) return entries;
  const ids: EngagementId[] = [];
  for (const entry of entries.value) {
    const id = EngagementId.safeParse(entry.name);
    if (!entry.isDirectory() || !id.success) continue;
    const paths = engagementPaths(dataRoot, id.data);
    if (paths.ok && (await exists(paths.value.manifest))) ids.push(id.data);
  }
  return ok(ids.sort());
}
