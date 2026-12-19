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

/** True when `span` starts or ends between the two halves of a surrogate pair. */
const splitsPair = (text: string, { start, end }: TextSpan) =>
  /[\uDC00-\uDFFF]/.test(text[start] ?? "") || /[\uD800-\uDBFF]/.test(text[end - 1] ?? "");

/**
 * Every place `quote` is in `text`, compared after whitespace normalisation on both sides
 * (BUILD-SPEC, Agent loop, Verify), in text order, as offsets into the original `text` from its
 * first to its last non-space character. A place that would cut an astral character in half is
 * not a match. Empty when the quote is not there or is only whitespace.
 */
export function findQuotes(text: string, quote: string): TextSpan[] {
  const wanted = normaliseQuote(quote);
  if (wanted.length === 0) return [];
  const haystack = normaliseWithOrigin(text);
  const found: TextSpan[] = [];
  for (
    let at = haystack.text.indexOf(wanted);
    at >= 0;
    at = haystack.text.indexOf(wanted, at + 1)
  ) {
    const first = haystack.origin[at] as number;
    const last = haystack.origin[at + wanted.length - 1] as number;
    const span = { start: first, end: last + 1 };
    if (!splitsPair(text, span)) found.push(span);
  }
  return found;
}

/** The first place `quote` is in `text` (`findQuotes`), or null when it is not there. */
export const findQuote = (text: string, quote: string): TextSpan | null =>
  findQuotes(text, quote)[0] ?? null;
