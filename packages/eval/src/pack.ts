import { readdir, realpath } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { aaError, type EvalLabels, err, ok, type Result } from "@aa/core";

/** Where the synthetic pack and its labels are committed: `packages/eval/fixtures`. */
export const FIXTURES_DIR = resolve(import.meta.dir, "..", "fixtures");
export const PACK_DIR = join(FIXTURES_DIR, "pack");
export const LABELS_DIR = join(FIXTURES_DIR, "labels");

const NOT_THE_PACK = aaError(
  "SECURITY_REFUSED",
  "Only the bundled synthetic evaluation pack, exactly as its labels list it, is sent to a model",
);

/** The pack-relative paths of every entry under `root`, or null when one is not a plain file. */
async function packFiles(root: string): Promise<string[] | null> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    if (!entry.isFile()) return null;
    files.push(relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"));
  }
  return files.sort();
}

/**
 * The guard that only synthetic evidence ever reaches a model (owner decision on #110): `dir`
 * must be the bundled pack itself (after resolving links), hold exactly the files its labels
 * list and no link or other special file, and the labels must mark the pack synthetic and NC.
 * Anything else is refused with SECURITY_REFUSED (exit code 2) before it is read.
 */
export async function checkSyntheticPack(dir: string, labels: EvalLabels): Promise<Result<void>> {
  if (labels.pack.synthetic !== true || labels.pack.classification !== "NC") {
    return err(NOT_THE_PACK);
  }
  try {
    const [given, bundled] = await Promise.all([realpath(dir), realpath(PACK_DIR)]);
    if (given !== bundled) return err(NOT_THE_PACK);
    const files = await packFiles(given);
    const labelled = labels.files.map((file) => file.path).sort();
    const same = files?.length === labelled.length && files.every((f, i) => f === labelled[i]);
    return same ? ok(undefined) : err(NOT_THE_PACK);
  } catch {
    return err(NOT_THE_PACK);
  }
}

/** Ingested from `PACK_DIR`, a file's stored path starts with the pack folder's name. */
const PACK_FOLDER = "pack/";

/** A stored path of the ingested pack as the labels give it, relative to the pack. */
export const packPath = (stored: string): string =>
  stored.startsWith(PACK_FOLDER) ? stored.slice(PACK_FOLDER.length) : stored;
