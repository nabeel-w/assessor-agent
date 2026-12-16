import type { RuleDocument } from "#src/input.ts";

/** Code-unit order, the same on every machine and locale. */
export const inOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Documents in path order, the order every rule lists files in. */
export const inPathOrder = (documents: readonly RuleDocument[]): RuleDocument[] =>
  [...documents].sort((a, b) => inOrder(a.file.originalPath, b.file.originalPath));
