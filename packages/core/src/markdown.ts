/**
 * Markdown text for one table cell or line (principle P7: one escaper for every Markdown view).
 * The text is client text, so every character Markdown or HTML would act on is escaped and line
 * breaks become spaces: it can never break out of its cell, start a heading or open a link. `&`
 * is escaped too, so client text such as `&lt;` shows as written, not as the entity it spells.
 */

const MARKDOWN_SPECIALS = /[\\`*_[\]<>|#&]/g;

/** `cell` as Markdown text: escaped, on one line; empty for `undefined`, yes or no for a boolean. */
export function markdownCell(cell: string | number | boolean | undefined): string {
  if (cell === undefined) return "";
  if (typeof cell === "boolean") return cell ? "yes" : "no";
  return String(cell)
    .replace(/\s+/g, " ")
    .trim()
    .replace(MARKDOWN_SPECIALS, (special) => `\\${special}`);
}
