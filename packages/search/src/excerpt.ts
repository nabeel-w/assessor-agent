import type { TextSpan } from "@aa/core";

/** Characters of context kept on each side of the span. */
export const EXCERPT_CONTEXT = 80;

/**
 * Characters that could change how a terminal shows the line: controls (ESC starts escape
 * sequences), format characters (bidi overrides and isolates), lone surrogates and the line and
 * paragraph separators. Each becomes a space, and runs of white space become one space.
 */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\s]+/gu;

/**
 * A one-line excerpt of `text` around `span` (or its start, with no span), for showing a hit:
 * up to `EXCERPT_CONTEXT` characters each side, cut at a space where one is near, with `…`
 * where it was cut, and every character that could break or reorder a terminal line replaced.
 * Client text: for the assessor's screen, never for a log.
 */
export function excerptOf(text: string, span: TextSpan | undefined): string {
  const start = span?.start ?? 0;
  const end = span?.end ?? 0;
  let from = Math.max(0, start - EXCERPT_CONTEXT);
  let to = Math.min(text.length, end + EXCERPT_CONTEXT);
  if (from > 0) {
    const space = text.indexOf(" ", from);
    if (space !== -1 && space < start) from = space + 1;
  }
  if (to < text.length) {
    const space = text.lastIndexOf(" ", to);
    if (space > end) to = space;
  }
  const body = text.slice(from, to).replace(UNSAFE, " ").trim();
  return `${from > 0 ? "…" : ""}${body}${to < text.length ? "…" : ""}`;
}
