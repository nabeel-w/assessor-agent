import { normaliseToken } from "@aa/core";

/**
 * The tokeniser (BUILD-SPEC search pipeline, step 1; P3-T1): splits text into search tokens, each
 * with where it is in the text, so the same function serves indexing (whose tokens are blinded
 * and stored) and querying (whose matches are found again in the decrypted chunk). Rules:
 *
 * - Text is matched after NFKC of each code point (full-width `ＩＳＭ－１２３４` reads as
 *   `ISM-1234`); token text then gets `normaliseToken` (NFKC, lowercase).
 * - An ISM control id (`ISM-1234`, also with an en or em dash, or no dash) is one token,
 *   `ism-1234`.
 * - A dotted acronym (`U.S.`, `e.g.`) is one token without its dots (`us`, `eg`), so it matches
 *   the same word written without them.
 * - A version number or dotted number (`1.3`, `v2.0.1`, `10.0.0.1`) is one token, dots kept and
 *   a leading `v` dropped, so `v1.3` and `1.3` match.
 * - Anything else is a run of letters, marks and digits: `AES-256` is `aes` then `256`, and
 *   acronyms such as `IRAP` or `MFA` are single words already.
 *
 * A token longer than `MAX_TOKEN_CHARS` code points is cut to that length, the same way at
 * indexing and at query time.
 */

/** One token: its normal form, and its span in the text (UTF-16 offsets, end exclusive). */
export interface Token {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

export const MAX_TOKEN_CHARS = 64;

const DASHES = "\\-\\u2010-\\u2015\\u2212";
const TOKEN = new RegExp(
  [
    `(?<ism>ISM[${DASHES}]?(?<id>\\d{4}))(?!\\p{N})`,
    "(?<acronym>\\p{L}(?:\\.\\p{L})+\\.?)(?![\\p{L}\\p{N}])",
    "(?<version>v?\\d+(?:\\.\\d+)+)",
    "(?<word>[\\p{L}\\p{M}\\p{N}]+)",
  ].join("|"),
  "giu",
);
const ASCII = /^\p{ASCII}*$/u;

/**
 * The text as the token pattern reads it (each code point in NFKC) and, for each of its UTF-16
 * units, where the code point it came from starts and ends in the original text.
 */
interface Folded {
  readonly text: string;
  readonly startOf: (unit: number) => number;
  readonly endOf: (unit: number) => number;
}

function fold(text: string): Folded {
  if (ASCII.test(text)) return { text, startOf: (unit) => unit, endOf: (unit) => unit + 1 };
  const parts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (const point of text) {
    const folded = point.normalize("NFKC");
    parts.push(folded);
    for (let unit = 0; unit < folded.length; unit++) {
      starts.push(at);
      ends.push(at + point.length);
    }
    at += point.length;
  }
  return {
    text: parts.join(""),
    startOf: (unit) => starts[unit] ?? text.length,
    endOf: (unit) => ends[unit] ?? text.length,
  };
}

/** Cuts a token to `MAX_TOKEN_CHARS` code points. */
const capped = (token: string): string =>
  token.length <= MAX_TOKEN_CHARS ? token : Array.from(token).slice(0, MAX_TOKEN_CHARS).join("");

function tokenText(groups: Record<string, string | undefined>, matched: string): string {
  if (groups.ism !== undefined) return `ism-${groups.id}`;
  if (groups.acronym !== undefined) return capped(normaliseToken(matched.replaceAll(".", "")));
  if (groups.version !== undefined) return capped(normaliseToken(matched).replace(/^v/, ""));
  return capped(normaliseToken(matched));
}

/** Every token of `text`, in order. */
export function tokenise(text: string): Token[] {
  const folded = fold(text);
  const tokens: Token[] = [];
  for (const match of folded.text.matchAll(TOKEN)) {
    const value = tokenText(match.groups ?? {}, match[0]);
    if (value.length === 0) continue;
    tokens.push({
      text: value,
      start: folded.startOf(match.index),
      end: folded.endOf(match.index + match[0].length - 1),
    });
  }
  return tokens;
}
