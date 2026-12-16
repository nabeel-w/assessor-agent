/** Orderings the rules share, so every rule sorts the same way on every machine. */

/** Code-unit order, the same on every machine and locale. */
export const inOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Which of two same files is the original: the shorter path (a copy is usually the longer name). */
export const originalFirst = (a: string, b: string): number => a.length - b.length || inOrder(a, b);
