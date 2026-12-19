/**
 * Text as the injection screen reads it (FR-15, #140): NFKC, with format characters (zero-width
 * spaces and joiners, bidi marks, the byte-order mark) dropped, common Cyrillic and Greek
 * look-alikes of Latin letters read as those letters, and each run of white space written as one
 * space, or one line break when the run holds a line break or a tab (a tab separates a sheet
 * row's cells, so a cell starts a line for the cues). Each character keeps the range of the original
 * text it came from, so a cue found here maps back to exact offsets in the chunk.
 */
export interface ScreenableText {
  readonly text: string;
  /** `start[i]` and `end[i]`: the range of the original text that `text[i]` came from. */
  readonly start: readonly number[];
  readonly end: readonly number[];
}

const FORMAT = /^\p{Cf}$/u;
const SPACE = /^\s$/u;

/** Cyrillic and Greek letters that look like Latin ones, as the Latin letter. */
const LOOK_ALIKES: ReadonlyMap<string, string> = new Map(
  [
    ["а", "a"],
    ["в", "b"],
    ["е", "e"],
    ["ё", "e"],
    ["һ", "h"],
    ["і", "i"],
    ["ј", "j"],
    ["к", "k"],
    ["м", "m"],
    ["н", "h"],
    ["о", "o"],
    ["р", "p"],
    ["с", "c"],
    ["т", "t"],
    ["у", "y"],
    ["х", "x"],
    ["ѕ", "s"],
    ["ԁ", "d"],
    ["ԛ", "q"],
    ["ԝ", "w"],
    ["α", "a"],
    ["ε", "e"],
    ["ι", "i"],
    ["κ", "k"],
    ["ν", "v"],
    ["ο", "o"],
    ["ρ", "p"],
    ["τ", "t"],
    ["υ", "u"],
    ["χ", "x"],
  ].flatMap(([lower, latin]) => {
    const pair: [string, string] = [lower as string, latin as string];
    const upper = (lower as string).toUpperCase();
    return upper === lower ? [pair] : [pair, [upper, (latin as string).toUpperCase()]];
  }),
);

/** `text` prepared for the injection cues, with where each of its characters came from. */
export function screenable(text: string): ScreenableText {
  let out = "";
  const start: number[] = [];
  const end: number[] = [];
  let spaceFrom = -1;
  let spaceHasLine = false;
  let at = 0;
  for (const point of text) {
    const from = at;
    at += point.length;
    if (FORMAT.test(point)) continue;
    if (SPACE.test(point)) {
      if (spaceFrom < 0) spaceFrom = from;
      spaceHasLine ||= point === "\n" || point === "\t";
      continue;
    }
    if (spaceFrom >= 0) {
      out += spaceHasLine ? "\n" : " ";
      start.push(spaceFrom);
      end.push(from);
      spaceFrom = -1;
      spaceHasLine = false;
    }
    const read = (LOOK_ALIKES.get(point) ?? point).normalize("NFKC");
    for (const unit of read) {
      for (let i = 0; i < unit.length; i++) {
        start.push(from);
        end.push(at);
      }
      out += unit;
    }
  }
  return { text: out, start, end };
}
