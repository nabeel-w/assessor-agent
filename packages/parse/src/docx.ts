import { fromPromise, ok, type ParsedSegment, type ParserPort } from "@aa/core";
import { toParseFailed } from "#src/failures.ts";

export const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** mammoth's raw text ends every paragraph, table cells' included, with a blank line. */
const PARAGRAPH_END = "\n\n";

/** One segment per paragraph with text; its number in the document is its line. */
function paragraphSegments(rawText: string): ParsedSegment[] {
  const paragraphs = rawText.split(PARAGRAPH_END);
  if (paragraphs.at(-1) === "") paragraphs.pop();
  return paragraphs.flatMap((text, i) =>
    text.trim() === "" ? [] : [{ text, lineStart: i + 1, lineEnd: i + 1 }],
  );
}

/**
 * DOCX through mammoth's raw text. A DOCX has no fixed pages, so positions are paragraphs: lines
 * count the document's paragraphs from 1, empty ones included. mammoth never opens files the
 * document links to (its `externalFileAccess` is off by default and the raw-text path takes no
 * options). mammoth is loaded on first use, so only the parse worker pays for it.
 */
export const docxParser: ParserPort = {
  mediaType: DOCX,
  async parse(bytes) {
    const { default: mammoth } = await import("mammoth");
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const raw = await fromPromise(mammoth.extractRawText({ buffer }), toParseFailed);
    return raw.ok ? ok({ mediaType: DOCX, segments: paragraphSegments(raw.value.value) }) : raw;
  },
};
