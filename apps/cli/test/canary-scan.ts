import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

const MAX_DEPTH = 4;
const MAX_FILE_BYTES = 64 * 1024 * 1024;

/**
 * Files under `roots` written at or after `sinceMs` that contain `canary`. Used to show that a
 * sandboxed parse leaves no plaintext behind (BUILD-SPEC P2, runtime rules: no temp files).
 */
export async function filesWithCanary(
  roots: readonly string[],
  sinceMs: number,
  canary: string,
): Promise<string[]> {
  const hits: string[] = [];
  const visit = async (path: string, depth: number): Promise<void> => {
    const info = await lstat(path).catch(() => undefined);
    if (info === undefined || info.isSymbolicLink()) return;
    if (info.isDirectory()) {
      if (depth >= MAX_DEPTH) return;
      const names = await readdir(path).catch(() => [] as string[]);
      for (const name of names) await visit(join(path, name), depth + 1);
      return;
    }
    if (!info.isFile() || info.mtimeMs < sinceMs || info.size > MAX_FILE_BYTES) return;
    const text = await Bun.file(path)
      .text()
      .catch(() => "");
    if (text.includes(canary)) hits.push(path);
  };
  for (const root of roots) await visit(root, 0);
  return hits;
}
