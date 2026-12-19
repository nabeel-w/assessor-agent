import { byCodeUnit } from "@aa/core";
import type { RuleDocument } from "#src/input.ts";

/** Orderings the rules share, so every rule sorts the same way on every machine (`byCodeUnit`). */

/** The day a file was ingested: files handed over on different days are different hand-overs. */
const ingestDay = (document: RuleDocument) => document.file.ingestedAt.slice(0, 10);

/**
 * Which of two same files is the original: the one ingested on an earlier day, then the shorter
 * path (a copy is usually the longer name). Within one day the ingest time says only the order a
 * folder was walked in, so it is not used (decision 0008). Same files have the same front page, so
 * an approved status or a version cannot tell them apart.
 */
export const originalFirst = (a: RuleDocument, b: RuleDocument): number => {
  const pathA = a.file.originalPath;
  const pathB = b.file.originalPath;
  return (
    byCodeUnit(ingestDay(a), ingestDay(b)) ||
    pathA.length - pathB.length ||
    byCodeUnit(pathA, pathB)
  );
};

/** Documents in path order, the order every rule lists files in. */
export const inPathOrder = (documents: readonly RuleDocument[]): RuleDocument[] =>
  [...documents].sort((a, b) => byCodeUnit(a.file.originalPath, b.file.originalPath));

/** The distinct values, in code-unit order. */
export const distinctSorted = (values: Iterable<string>): string[] =>
  [...new Set(values)].sort(byCodeUnit);
