/** A run of evidence text, cited by the proposal or not. */
export interface Segment {
  readonly text: string;
  readonly cited: boolean;
}

interface Range {
  readonly start: number;
  readonly end: number;
}

/** The ranges clamped to the text, empty ones dropped, sorted and merged where they touch. */
function merged(length: number, ranges: readonly Range[]): Range[] {
  const sorted = ranges
    .map((r) => ({ start: Math.max(0, r.start), end: Math.min(length, r.end) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);
  const out: Range[] = [];
  for (const range of sorted) {
    const last = out.at(-1);
    if (last !== undefined && range.start <= last.end) {
      out[out.length - 1] = { start: last.start, end: Math.max(last.end, range.end) };
    } else {
      out.push(range);
    }
  }
  return out;
}

/** `text` cut into segments, the cited ranges marked; joined, the segments give `text` back. */
export function segmentsOf(text: string, ranges: readonly Range[]): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const { start, end } of merged(text.length, ranges)) {
    if (start > at) out.push({ text: text.slice(at, start), cited: false });
    out.push({ text: text.slice(start, end), cited: true });
    at = end;
  }
  if (at < text.length || out.length === 0) out.push({ text: text.slice(at), cited: false });
  return out;
}

/**
 * `text` as lines of segments, for the evidence pane: split at each line break, a cited range
 * that crosses one marked on both lines.
 */
export function highlightedLines(text: string, ranges: readonly Range[]): Segment[][] {
  const lines: Segment[][] = [[]];
  for (const segment of segmentsOf(text, ranges)) {
    segment.text.split("\n").forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part !== "") lines.at(-1)?.push({ text: part, cited: segment.cited });
    });
  }
  return lines;
}
