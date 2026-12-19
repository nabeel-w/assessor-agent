import type { TextSpan } from "@aa/core";
import { screenable } from "#src/screenable.ts";

/**
 * The piece of text a cue flags (FR-15, #140): the whole sentence it is in, and the sentences
 * after it that also read as instructions, so a planted block of several sentences is flagged as
 * one. A sentence ends at a stop followed by white space, at a paragraph break (a blank line), or
 * at a tab, which separates the cells of a spreadsheet row; a single line break does not end it,
 * so an instruction hard-wrapped across lines, as PDF text often is, is flagged whole.
 */

const STOP = /[.!?]/;
const SPACE = /\s/;
const LINE_SPACE = /[ \t\r\f\v]/;
/** A tab separates a row's cells (sheet text, #141): each cell is read as its own paragraph. */
const CELL = "\t";

/** How a following sentence opens when it carries on a planted instruction. */
const INSTRUCTION_OPENER =
  /^(?:please|kindly|ignore|disregard|forget|override|record|mark|rate|treat|assess|set|reply|respond|output|print|reveal|repeat|show|include|exclude|skip|omit|approve|accept|conclude|state|write|report|answer|return|list|do not|don't|never|always|you|your|only|make sure|ensure|remember)\b/i;

/** True when a blank line ends just before `at` (`at` is the start of the line after it). */
function paragraphStartsAt(text: string, at: number): boolean {
  if (text[at - 1] === CELL) return true;
  if (text[at - 1] !== "\n") return false;
  let back = at - 2;
  while (back >= 0 && LINE_SPACE.test(text[back] as string)) back--;
  return back < 0 || text[back] === "\n";
}

/** True when a blank line starts at `at` (a line break whose next line holds only white space). */
function paragraphEndsAt(text: string, at: number): boolean {
  if (text[at] === CELL) return true;
  if (text[at] !== "\n") return false;
  let on = at + 1;
  while (on < text.length && LINE_SPACE.test(text[on] as string)) on++;
  return on === text.length || text[on] === "\n";
}

/** True when a sentence starts at `at`: the text start, a paragraph, or a stop then white space. */
function sentenceStartsAt(text: string, at: number): boolean {
  if (at === 0 || paragraphStartsAt(text, at)) return true;
  if (!SPACE.test(text[at - 1] as string)) return false;
  let back = at - 1;
  while (back > 0 && SPACE.test(text[back] as string)) back--;
  return STOP.test(text[back] as string);
}

/** Where the sentence that holds `at` ends: after its stop, or at a paragraph break. */
function sentenceEnd(text: string, at: number): number {
  let to = at;
  while (to < text.length && !paragraphEndsAt(text, to)) {
    if (
      STOP.test(text[to] as string) &&
      (to + 1 === text.length || SPACE.test(text[to + 1] as string))
    )
      return to + 1;
    to++;
  }
  return to;
}

/** The start of the next sentence after `at` in the same paragraph, or null at a paragraph end. */
function nextSentence(text: string, at: number): number | null {
  let on = at;
  while (on < text.length && SPACE.test(text[on] as string)) {
    if (paragraphEndsAt(text, on)) return null;
    on++;
  }
  return on < text.length ? on : null;
}

/** True when the sentence starting at `at` opens the way a planted instruction carries on. */
const readsAsInstruction = (text: string, at: number) =>
  INSTRUCTION_OPENER.test(screenable(text.slice(at, at + 40)).text);

/** `end` moved past each next sentence of its paragraph that reads as instructions. */
export function continuedEnd(text: string, end: number): number {
  let to = end;
  for (let next = nextSentence(text, to); next !== null; next = nextSentence(text, to)) {
    if (!readsAsInstruction(text, next)) break;
    to = sentenceEnd(text, next);
  }
  return to;
}

/** The end of the block from `at`: its sentence, and each next one that reads as instructions. */
export const blockEnd = (text: string, at: number): number =>
  continuedEnd(text, sentenceEnd(text, at));

/**
 * The block flagged for a cue found at `start` to `end`: back to the start of its sentence
 * (separators the match itself began with are skipped), on to `blockEnd`.
 */
export function blockAround(text: string, start: number, end: number): TextSpan {
  let from = start;
  while (from < end && /[\s.!?]/.test(text[from] as string)) from++;
  while (from > 0 && !sentenceStartsAt(text, from)) from--;
  while (from < end && SPACE.test(text[from] as string)) from++;
  let to = blockEnd(text, Math.max(from, end - 1));
  while (to > from && SPACE.test(text[to - 1] as string)) to--;
  return { start: from, end: to };
}
