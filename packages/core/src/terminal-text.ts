/**
 * Characters that could change how a terminal shows client text: controls (ESC starts escape
 * sequences), format characters (bidi overrides and isolates), lone surrogates, the line and
 * paragraph separators, and white space other than a plain space. Shared by the one-line search
 * excerpts (`@aa/search`) and the review screen's evidence pane (`@aa/ui`).
 */
const UNSAFE_CHAR = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\s]/gu;

/** Runs of the same characters, for text cut to one line. */
export const TERMINAL_UNSAFE_RUN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\s]+/gu;

/**
 * `text` for a terminal with its lines kept: every character above but the line break becomes a
 * space, one for one, so UTF-16 offsets into `text` (cited spans) still hold. Client text: for
 * the assessor's screen, never for a log.
 */
export const terminalText = (text: string): string =>
  text.replace(UNSAFE_CHAR, (c) => (c === "\n" ? c : " ".repeat(c.length)));
