import type { Entry, Tone } from "#src/shell/types.ts";

/**
 * The conversation laid out as screen lines (P12), so the app can scroll it a line at a time:
 * Ink draws only the lines in view, whatever the length of the session. Pure and width-exact:
 * wide characters (CJK, emoji) count as the terminal draws them.
 */

/** One run of text in one style. */
export interface Segment {
  readonly text: string;
  readonly tone?: Tone | undefined;
  readonly bold?: boolean | undefined;
  readonly italic?: boolean | undefined;
}

export type Line = readonly Segment[];

/** Columns `text` takes on a terminal. */
export const widthOf = (text: string): number => Bun.stringWidth(text);

/**
 * `text` broken into lines of at most `width` columns, at spaces where it can be and mid-word
 * where a word is longer than a line. Line breaks in `text` are kept.
 */
export function wrapText(text: string, width: number): string[] {
  const room = Math.max(1, width);
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    let used = 0;
    for (const word of paragraph.split(/(\s+)/)) {
      if (word === "") continue;
      const w = widthOf(word);
      if (used + w <= room) {
        line += word;
        used += w;
        continue;
      }
      if (/^\s+$/.test(word)) {
        lines.push(line.trimEnd());
        line = "";
        used = 0;
        continue;
      }
      if (used > 0) lines.push(line.trimEnd());
      line = "";
      used = 0;
      for (const char of word) {
        const cw = widthOf(char);
        if (used + cw > room && used > 0) {
          lines.push(line);
          line = "";
          used = 0;
        }
        line += char;
        used += cw;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/** `text` wrapped under a first-line `lead` (such as "› "), later lines indented to match. */
function block(
  lead: Segment,
  text: string,
  width: number,
  style: Omit<Segment, "text"> = {},
): Line[] {
  const indent = " ".repeat(widthOf(lead.text));
  return wrapText(text, width - indent.length).map((line, i) => [
    i === 0 ? lead : { text: indent },
    { ...style, text: line },
  ]);
}

const BLANK: Line = [{ text: "" }];

/** The lines of one entry, with a blank line after it. */
export function entryLines(entry: Entry, width: number): Line[] {
  switch (entry.kind) {
    case "user":
      return [...block({ text: "› ", tone: "accent", bold: true }, entry.text, width), BLANK];
    case "notice":
      return [
        ...block({ text: "• ", tone: entry.tone }, entry.text, width, { tone: entry.tone }),
        BLANK,
      ];
    case "output": {
      const title = block({ text: "▸ ", tone: entry.tone, bold: true }, entry.title, width, {
        tone: entry.tone,
        bold: true,
      });
      const body = entry.text.replace(/\n+$/, "");
      const lines = body === "" ? [] : block({ text: "  " }, body, width);
      return [...title, ...lines, BLANK];
    }
    case "answer": {
      const lines = block({ text: "◆ ", tone: "accent", bold: true }, entry.text, width);
      if (entry.citations.length > 0) {
        lines.push([{ text: "  Sources", tone: "muted", bold: true }]);
        entry.citations.forEach((citation, i) => {
          const n = `  [${i + 1}] `;
          lines.push(...block({ text: n, tone: "info" }, citation.file, width, { bold: true }));
          lines.push(
            ...block({ text: " ".repeat(n.length) }, `“${citation.quote}”`, width, {
              italic: true,
              tone: "muted",
            }),
          );
        });
      }
      lines.push(...block({ text: "  " }, entry.by, width, { tone: "muted" }));
      return [...lines, BLANK];
    }
  }
}

/** Every entry's lines, in order. */
export const transcriptLines = (entries: readonly Entry[], width: number): Line[] =>
  entries.flatMap((entry) => entryLines(entry, width));

/**
 * The lines in view: `height` lines ending `scroll` lines above the bottom (0 follows the newest).
 * `scroll` is clamped, so scrolling past the top stops there.
 */
export function viewLines(
  lines: readonly Line[],
  height: number,
  scroll: number,
): { readonly lines: readonly Line[]; readonly scroll: number; readonly above: number } {
  const rows = Math.max(1, height);
  const maxScroll = Math.max(0, lines.length - rows);
  const clamped = Math.max(0, Math.min(scroll, maxScroll));
  const end = lines.length - clamped;
  const start = Math.max(0, end - rows);
  return { lines: lines.slice(start, end), scroll: clamped, above: start };
}
