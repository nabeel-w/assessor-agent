/** Text helpers the rules share. */

/** Code-unit order, the same on every machine and locale. */
export const inOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Text with case and white space evened out, for telling whether two texts say the same. */
export const evenText = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/** The distinct values, in code-unit order. */
export const distinctSorted = (values: Iterable<string>): string[] =>
  [...new Set(values)].sort(inOrder);
