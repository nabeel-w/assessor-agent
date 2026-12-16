/**
 * A quote as the citation checks compare it (BUILD-SPEC, Agent loop, Verify): every run of
 * whitespace becomes one space and the ends are trimmed, so a line break in a PDF or a cell
 * never makes an exact quote fail to match.
 */
export function normaliseQuote(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
