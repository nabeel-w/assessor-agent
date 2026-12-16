import { readdirSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { type FileDigest, SUMS_FILE } from "@aa/core";
import { formatSums } from "#src/checksums.ts";
import { byCodeUnit } from "#src/order.ts";

/** Files a checksums file never lists: itself and its detached minisign signature. */
const NOT_SUMMED: ReadonlySet<string> = new Set([SUMS_FILE, `${SUMS_FILE}.minisig`]);

/** Every file under `dir`, as sorted `/`-separated paths relative to `dir`. */
export function listFiles(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(dir, prefix)).sort(byCodeUnit)) {
    const path = prefix === "" ? name : posix.join(prefix, name);
    if (statSync(join(dir, path)).isDirectory()) out.push(...listFiles(dir, path));
    else out.push(path);
  }
  return out.sort(byCodeUnit);
}

/**
 * SHA-256 of a file, streamed so a 100 MB binary is never held in memory twice. This is a
 * dev-only release tool: hashing here is integrity checking of public build output, not product
 * crypto, so it does not go through packages/crypto (the same reasoning as tools/spike).
 */
export async function sha256File(path: string): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk);
  return hasher.digest("hex");
}

/** SHA-256 of every file in a release folder, the checksums file and its signature excepted. */
export async function digestDir(dir: string): Promise<FileDigest[]> {
  const digests: FileDigest[] = [];
  for (const path of listFiles(dir).filter((p) => !NOT_SUMMED.has(posix.basename(p)))) {
    digests.push({ path, sha256: await sha256File(join(dir, path)) });
  }
  return digests;
}

/** Writes `<dir>/SHA256SUMS` and returns the digests it lists. */
export async function writeSums(dir: string): Promise<FileDigest[]> {
  const digests = await digestDir(dir);
  await Bun.write(join(dir, SUMS_FILE), formatSums(digests));
  return digests;
}
