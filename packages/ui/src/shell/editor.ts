/**
 * The one-line editor behind the input box and the text fields (P12): pure, so every key is a
 * unit test. Positions count UTF-16 code units, as JavaScript strings do; a surrogate pair is
 * stepped over whole, so an emoji is never split.
 */

export interface EditorState {
  readonly text: string;
  readonly cursor: number;
}

/** A key as the editor reads it; the app maps Ink's keys onto this. */
export interface EditorKey {
  readonly input: string;
  readonly left?: boolean;
  readonly right?: boolean;
  readonly home?: boolean;
  readonly end?: boolean;
  readonly backspace?: boolean;
  readonly delete?: boolean;
  readonly ctrl?: boolean;
  readonly meta?: boolean;
}

export const EMPTY_EDITOR: EditorState = { text: "", cursor: 0 };

export const editorOf = (text: string): EditorState => ({ text, cursor: text.length });

const isHigh = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLow = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/** The position one character before `at`, stepping over a surrogate pair whole. */
export function before(text: string, at: number): number {
  if (at <= 0) return 0;
  const step = at >= 2 && isLow(text.charCodeAt(at - 1)) && isHigh(text.charCodeAt(at - 2));
  return at - (step ? 2 : 1);
}

/** The position one character after `at`. */
export function after(text: string, at: number): number {
  if (at >= text.length) return text.length;
  const step = isHigh(text.charCodeAt(at)) && isLow(text.charCodeAt(at + 1));
  return at + (step ? 2 : 1);
}

const isSpace = (char: string | undefined) => char !== undefined && /\s/.test(char);

/** The start of the word before `at`, as Ctrl-W and Alt-B find it. */
export function wordBefore(text: string, at: number): number {
  let i = at;
  while (i > 0 && isSpace(text[i - 1])) i--;
  while (i > 0 && !isSpace(text[i - 1])) i--;
  return i;
}

/** The end of the word after `at`, as Alt-F finds it. */
export function wordAfter(text: string, at: number): number {
  let i = at;
  while (i < text.length && isSpace(text[i])) i++;
  while (i < text.length && !isSpace(text[i])) i++;
  return i;
}

/** Typed or pasted text, with line breaks and other control characters made spaces or dropped. */
export function cleanInput(input: string): string {
  return input
    .replace(/\r\n|\r|\n|\t/g, " ")
    .split("")
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f && !(code >= 0x80 && code < 0xa0);
    })
    .join("");
}

const at = (text: string, cursor: number): EditorState => ({ text, cursor });

/** The state after `key`, or the same state for a key the editor does not use. */
export function editKey(state: EditorState, key: EditorKey, maxLength = Infinity): EditorState {
  const { text, cursor } = state;
  if (key.ctrl) {
    switch (key.input) {
      case "a":
        return at(text, 0);
      case "e":
        return at(text, text.length);
      case "b":
        return at(text, before(text, cursor));
      case "f":
        return at(text, after(text, cursor));
      case "u":
        return at(text.slice(cursor), 0);
      case "k":
        return at(text.slice(0, cursor), cursor);
      case "w": {
        const start = wordBefore(text, cursor);
        return at(text.slice(0, start) + text.slice(cursor), start);
      }
      default:
        if (key.left) return at(text, wordBefore(text, cursor));
        if (key.right) return at(text, wordAfter(text, cursor));
        return state;
    }
  }
  if (key.meta && (key.input === "b" || key.left)) return at(text, wordBefore(text, cursor));
  if (key.meta && (key.input === "f" || key.right)) return at(text, wordAfter(text, cursor));
  if (key.meta && key.backspace) {
    const start = wordBefore(text, cursor);
    return at(text.slice(0, start) + text.slice(cursor), start);
  }
  if (key.left) return at(text, before(text, cursor));
  if (key.right) return at(text, after(text, cursor));
  if (key.home) return at(text, 0);
  if (key.end) return at(text, text.length);
  if (key.backspace) {
    const start = before(text, cursor);
    return at(text.slice(0, start) + text.slice(cursor), start);
  }
  if (key.delete) return at(text.slice(0, cursor) + text.slice(after(text, cursor)), cursor);
  if (key.meta) return state;
  return insert(state, key.input, maxLength);
}

/** `input` typed or pasted at the cursor, cleaned, and cut to fit `maxLength`. */
export function insert(state: EditorState, input: string, maxLength = Infinity): EditorState {
  const room = Math.max(0, maxLength - state.text.length);
  const typed = cleanInput(input).slice(0, room);
  if (typed === "") return state;
  const text = state.text.slice(0, state.cursor) + typed + state.text.slice(state.cursor);
  return at(text, state.cursor + typed.length);
}

/** The history of submitted lines, newest last, and where Up and Down have moved in it. */
export interface History {
  readonly lines: readonly string[];
  /** lines.length when not browsing; the draft typed before browsing is kept in `draft`. */
  readonly index: number;
  readonly draft: string;
}

export const EMPTY_HISTORY: History = { lines: [], index: 0, draft: "" };

/** The most lines remembered, in memory only (never written to disk). */
export const MAX_HISTORY = 100;

/** `line` added to the history (not twice in a row, never blank); browsing ends. */
export function remember(history: History, line: string): History {
  const trimmed = line.trim();
  const last = history.lines.at(-1);
  const lines =
    trimmed === "" || trimmed === last
      ? history.lines
      : [...history.lines, trimmed].slice(-MAX_HISTORY);
  return { lines, index: lines.length, draft: "" };
}

/** One step back (`-1`, Up) or forward (`1`, Down) through the history, from the current text. */
export function browse(
  history: History,
  current: string,
  step: -1 | 1,
): { readonly history: History; readonly text: string } | null {
  const index = history.index + step;
  if (index < 0 || index > history.lines.length) return null;
  const draft = history.index === history.lines.length ? current : history.draft;
  const text = index === history.lines.length ? draft : (history.lines[index] ?? "");
  return { history: { ...history, index, draft }, text };
}
