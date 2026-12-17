import type { FileDigest } from "@aa/core";
import { byCodeUnit } from "#src/order.ts";

/** The checksums file: one `<hex>  <path>` line per file, sorted by path. */
export function formatSums(digests: readonly FileDigest[]): string {
  const sorted = [...digests].sort((a, b) => byCodeUnit(a.path, b.path));
  return sorted.map((d) => `${d.sha256}  ${d.path}\n`).join("");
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
