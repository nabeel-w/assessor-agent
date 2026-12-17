import { TERMINAL_UNSAFE_RUN, type TextSpan } from "@aa/core";

/** Characters of context kept on each side of the span. */
export const EXCERPT_CONTEXT = 80;

/**
 * A one-line excerpt of `text` around `span` (or its start, with no span), for showing a hit:
 * up to `EXCERPT_CONTEXT` characters each side, cut at a space where one is near, with `…`
 * where it was cut, and every run of characters that could break or reorder a terminal line
 * (`TERMINAL_UNSAFE_RUN`) made one space.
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
  const body = text.slice(from, to).replace(TERMINAL_UNSAFE_RUN, " ").trim();
  return `${from > 0 ? "…" : ""}${body}${to < text.length ? "…" : ""}`;
}
