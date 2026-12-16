import { normaliseQuote, type TextSpan } from "@aa/core";

const WHITESPACE = /\s/;

/** Text as `normaliseQuote` writes it, with the offset in the original of each of its characters. */
interface NormalisedText {
  readonly text: string;
  /** `origin[i]` is the offset in the original text of `text[i]`. */
  readonly origin: readonly number[];
}

/**
 * Normalises `text` exactly as `normaliseQuote` does (each run of whitespace becomes one space,
 * ends trimmed) and keeps where each character came from, so a match in the normalised text maps
 * back to exact offsets in the stored chunk text.
 */
export function normaliseWithOrigin(text: string): NormalisedText {
  let out = "";
  const origin: number[] = [];
  let pendingSpace = -1;
  for (let at = 0; at < text.length; at++) {
    const char = text[at] as string;
    if (WHITESPACE.test(char)) {
      if (pendingSpace < 0 && out.length > 0) pendingSpace = at;
      continue;
    }
    if (pendingSpace >= 0) {
      out += " ";
      origin.push(pendingSpace);
      pendingSpace = -1;
    }
    out += char;
    origin.push(at);
  }
  return { text: out, origin };
}

/**
 * Where `quote` is in `text`, compared after whitespace normalisation on both sides (BUILD-SPEC,
 * Agent loop, Verify): the first match, as offsets into the original `text`, from its first to
 * its last non-space character. Null when the quote is not there or is only whitespace.
 */
export function findQuote(text: string, quote: string): TextSpan | null {
  const wanted = normaliseQuote(quote);
  if (wanted.length === 0) return null;
  const haystack = normaliseWithOrigin(text);
  const at = haystack.text.indexOf(wanted);
  if (at < 0) return null;
  const first = haystack.origin[at] as number;
  const last = haystack.origin[at + wanted.length - 1] as number;
  return { start: first, end: last + 1 };
}
