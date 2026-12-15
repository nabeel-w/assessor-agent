import { splitLines } from "#src/lines.ts";
import { MEDIA } from "#src/media-types.ts";
import { type BlockRules, blockSegments } from "#src/text/blocks.ts";
import { textParser } from "#src/text/text-parser.ts";

const ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** A code fence closes on a line of the same character, at least as long as the opening run. */
function fenceCloser(line: string): ((line: string) => boolean) | undefined {
  const run = FENCE.exec(line)?.[1];
  if (run === undefined) return undefined;
  const closing = new RegExp(`^ {0,3}${run[0]}{${run.length},}\\s*$`);
  return (candidate) => closing.test(candidate);
}

const MARKDOWN_BLOCKS: BlockRules = {
  isSingleLineBlock: (line) => ATX_HEADING.test(line),
  fenceCloser,
};

/**
 * Markdown, kept as its source text: one segment per heading, per fenced code block (blank lines
 * inside it included) and per paragraph, each with its line range.
 */
export const markdownParser = textParser(MEDIA.markdown, (text) =>
  blockSegments(splitLines(text), MARKDOWN_BLOCKS),
);
