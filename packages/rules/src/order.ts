import { byCodeUnit } from "@aa/core";
import type { RuleDocument } from "#src/input.ts";

/** Orderings the rules share, so every rule sorts the same way on every machine (`byCodeUnit`). */

/** Which of two same files is the original: the shorter path (a copy is usually the longer name). */
export const originalFirst = (a: string, b: string): number =>
  a.length - b.length || byCodeUnit(a, b);

/** Documents in path order, the order every rule lists files in. */
export const inPathOrder = (documents: readonly RuleDocument[]): RuleDocument[] =>
  [...documents].sort((a, b) => byCodeUnit(a.file.originalPath, b.file.originalPath));

/** The distinct values, in code-unit order. */
export const distinctSorted = (values: Iterable<string>): string[] =>
  [...new Set(values)].sort(byCodeUnit);
