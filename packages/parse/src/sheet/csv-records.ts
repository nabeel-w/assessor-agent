/** One CSV record: its fields and the lines it spans (a quoted field may hold line breaks). */
export interface CsvRecord {
  readonly fields: readonly string[];
  readonly lineStart: number;
  readonly lineEnd: number;
}

const QUOTE = '"';
const DELIMITER = ",";

/** Length of the line break at `i` (`\r\n`, `\r` or `\n`), or 0 when there is none. */
function lineBreakAt(text: string, i: number): number {
  const c = text[i];
  if (c === "\n") return 1;
  if (c === "\r") return text[i + 1] === "\n" ? 2 : 1;
  return 0;
}

/**
 * Reads comma-separated records (RFC 4180), leniently: a quote opens a quoted field only at the
 * start of a field, `""` inside one is a quote, and any other text after a closing quote is kept.
 * Line breaks inside a quoted field become `\n`. An unclosed quote runs to the end of the text.
 * A final line break does not start another record.
 */
export function* csvRecords(text: string): Generator<CsvRecord> {
  let fields: string[] = [];
  let field = "";
  let fieldStart = true;
  let quoted = false;
  let line = 1;
  let lineStart = 1;
  let i = 0;
  const endField = () => {
    fields.push(field);
    field = "";
    fieldStart = true;
  };
  while (i < text.length) {
    const breakLength = lineBreakAt(text, i);
    const c = text[i] as string;
    if (quoted) {
      if (c === QUOTE && text[i + 1] === QUOTE) {
        field += QUOTE;
        i += 2;
        continue;
      }
      if (c === QUOTE) quoted = false;
      else if (breakLength > 0) {
        field += "\n";
        line++;
      } else field += c;
      i += Math.max(breakLength, 1);
      continue;
    }
    if (breakLength > 0) {
      endField();
      yield { fields, lineStart, lineEnd: line };
      fields = [];
      line++;
      lineStart = line;
      i += breakLength;
      continue;
    }
    if (c === DELIMITER) endField();
    else if (c === QUOTE && fieldStart) {
      quoted = true;
      fieldStart = false;
    } else {
      field += c;
      fieldStart = false;
    }
    i++;
  }
  if (fields.length > 0 || field !== "" || !fieldStart) {
    endField();
    yield { fields, lineStart, lineEnd: line };
  }
}
