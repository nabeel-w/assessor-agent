/** One CSV record: its fields and the lines it spans (a quoted field may hold line breaks). */
export interface CsvRecord {
  readonly fields: readonly string[];
  readonly lineStart: number;
  readonly lineEnd: number;
}

const QUOTE = 0x22;
const COMMA = 0x2c;
const CR = 0x0d;
const LF = 0x0a;

/** Length of the line break at `i` (`\r\n`, `\r` or `\n`), or 0 when there is none. */
function lineBreakAt(text: string, i: number): number {
  const c = text.charCodeAt(i);
  if (c === LF) return 1;
  if (c === CR) return text.charCodeAt(i + 1) === LF ? 2 : 1;
  return 0;
}

/** Where unquoted text starting at `i` ends: the next comma or line break, or the text's end. */
function plainEnd(text: string, i: number): number {
  for (let j = i; j < text.length; j++) {
    const c = text.charCodeAt(j);
    if (c === COMMA || c === CR || c === LF) return j;
  }
  return text.length;
}

/** One field: its text, the index just past it, and the line breaks inside its quotes. */
interface Field {
  readonly text: string;
  readonly end: number;
  readonly breaks: number;
}

/**
 * The quoted field whose opening quote is at `start`. Its text is built from slices of the input
 * (runs between escaped quotes and `\r` line breaks), never a character at a time, so memory
 * stays near the field's own size however long it is.
 */
function quotedField(text: string, start: number): Field {
  const parts: string[] = [];
  let run = start + 1;
  let breaks = 0;
  let i = run;
  while (i < text.length) {
    if (text.charCodeAt(i) === QUOTE) {
      if (text.charCodeAt(i + 1) === QUOTE) {
        parts.push(text.slice(run, i + 1));
        i += 2;
        run = i;
        continue;
      }
      parts.push(text.slice(run, i));
      const end = plainEnd(text, i + 1);
      parts.push(text.slice(i + 1, end));
      return { text: parts.join(""), end, breaks };
    }
    const breakLength = lineBreakAt(text, i);
    if (breakLength > 0) {
      breaks++;
      i += breakLength;
      // A plain `\n` stays inside the run; a `\r` or `\r\n` ends it, as one part.
      if (breakLength === 1 && text.charCodeAt(i - 1) === LF) continue;
      parts.push(`${text.slice(run, i - breakLength)}\n`);
      run = i;
      continue;
    }
    i++;
  }
  parts.push(text.slice(run));
  return { text: parts.join(""), end: text.length, breaks };
}

function fieldAt(text: string, start: number): Field {
  if (text.charCodeAt(start) === QUOTE) return quotedField(text, start);
  const end = plainEnd(text, start);
  return { text: text.slice(start, end), end, breaks: 0 };
}

/**
 * Reads comma-separated records (RFC 4180), leniently: a quote opens a quoted field only at the
 * start of a field, `""` inside one is a quote, and any other text after a closing quote is kept.
 * Line breaks inside a quoted field become `\n`. An unclosed quote runs to the end of the text.
 * A final line break does not start another record.
 */
export function* csvRecords(text: string): Generator<CsvRecord> {
  let i = 0;
  let line = 1;
  while (i < text.length) {
    const lineStart = line;
    const fields: string[] = [];
    for (;;) {
      const field = fieldAt(text, i);
      fields.push(field.text);
      line += field.breaks;
      i = field.end;
      if (text.charCodeAt(i) !== COMMA) break;
      i++;
    }
    yield { fields, lineStart, lineEnd: line };
    if (i < text.length) {
      i += lineBreakAt(text, i);
      line++;
    }
  }
}
