import { byCodeUnit } from "#src/order.ts";

/** Name of the checksums file, in the format `sha256sum --check` reads. */
export const SUMS_FILE = "SHA256SUMS";

/** One file's SHA-256, by its path relative to the release folder (always with `/`). */
export interface FileDigest {
  readonly path: string;
  readonly sha256: string;
}

const HEX_SHA256 = /^[0-9a-f]{64}$/;

/** A path a checksums file may name: relative, `/`-separated, no `.` or `..` parts, one line. */
export function isSafeRelativePath(path: string): boolean {
  if (path === "" || path.startsWith("/") || /[\\\r\n\0]/.test(path)) return false;
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/** The checksums file: one `<hex>  <path>` line per file, sorted by path. */
export function formatSums(digests: readonly FileDigest[]): string {
  const sorted = [...digests].sort((a, b) => byCodeUnit(a.path, b.path));
  return sorted.map((d) => `${d.sha256}  ${d.path}\n`).join("");
}

export type ParsedSums =
  | { readonly ok: true; readonly digests: readonly FileDigest[] }
  | { readonly ok: false; readonly message: string };

/** Parses a checksums file written by `formatSums` or `sha256sum` (text or `*` binary mode). */
export function parseSums(text: string): ParsedSums {
  const digests: FileDigest[] = [];
  const seen = new Set<string>();
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  for (const [index, line] of lines.entries()) {
    const match = /^([0-9a-f]+) [ *](.+)$/.exec(line);
    const sha256 = match?.[1] ?? "";
    const path = match?.[2] ?? "";
    if (!HEX_SHA256.test(sha256) || !isSafeRelativePath(path) || seen.has(path)) {
      return { ok: false, message: `line ${index + 1} is not a valid, unique checksum line` };
    }
    seen.add(path);
    digests.push({ path, sha256 });
  }
  return { ok: true, digests };
}

/** How two checksum lists differ, each list sorted by path. */
export interface SumsDiff {
  readonly onlyInFirst: readonly string[];
  readonly onlyInSecond: readonly string[];
  readonly changed: readonly string[];
}

/** Compares two checksum lists file by file. */
export function compareSums(first: readonly FileDigest[], second: readonly FileDigest[]): SumsDiff {
  const a = new Map(first.map((d) => [d.path, d.sha256]));
  const b = new Map(second.map((d) => [d.path, d.sha256]));
  const sorted = (paths: Iterable<string>) => [...paths].sort(byCodeUnit);
  return {
    onlyInFirst: sorted([...a.keys()].filter((path) => !b.has(path))),
    onlyInSecond: sorted([...b.keys()].filter((path) => !a.has(path))),
    changed: sorted([...a.keys()].filter((path) => b.has(path) && b.get(path) !== a.get(path))),
  };
}

export function isIdentical(diff: SumsDiff): boolean {
  return diff.onlyInFirst.length + diff.onlyInSecond.length + diff.changed.length === 0;
}

/** One line per difference, for logs. */
export function describeDiff(diff: SumsDiff): string[] {
  return [
    ...diff.changed.map((path) => `different: ${path}`),
    ...diff.onlyInFirst.map((path) => `only in the first build: ${path}`),
    ...diff.onlyInSecond.map((path) => `only in the second build: ${path}`),
  ];
}
