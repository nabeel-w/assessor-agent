import { ok, PARSE_LIMITS, type ParsedSegment } from "@aa/core";
import { PARSE_ERRORS } from "#src/errors.ts";
import { type LeafParser, PASS_THROUGH_GUARD } from "#src/leaf.ts";
import { OCR_MEDIA_TYPES } from "#src/media-types.ts";
import type { OcrEngine, OcrParagraph } from "#src/ocr/engine.ts";
import { checkImageSize } from "#src/ocr/image-size.ts";

/**
 * One segment per paragraph OCR found, with its line range among all the image's lines
 * (counting from 1) and the engine's confidence rounded to a whole number.
 */
export function ocrSegments(paragraphs: readonly OcrParagraph[]): ParsedSegment[] {
  let line = 1;
  return paragraphs.map(({ lines, confidence }) => {
    const segment = {
      text: lines.join("\n"),
      lineStart: line,
      lineEnd: line + lines.length - 1,
      confidence: Math.round(confidence),
    };
    line += lines.length;
    return segment;
  });
}

/**
 * Leaf parsers for the images OCR reads (PNG, JPEG, TIFF), all sharing `engine`. Each checks the
 * size the image's header declares against the walk's limits before the engine decodes anything,
 * and runs the engine under the walk's guard, as the PDF leaf runs PDF.js.
 */
export function imageLeafParsers(engine: OcrEngine): LeafParser[] {
  return [...OCR_MEDIA_TYPES].map((mediaType) => ({
    mediaType,
    async parse(bytes, ctx) {
      const limits = ctx?.limits ?? PARSE_LIMITS;
      const size = checkImageSize(mediaType, bytes, limits);
      if (!size.ok) return size;
      const guard = ctx?.guard ?? PASS_THROUGH_GUARD;
      const read = await guard(
        () => engine.recognize(bytes, limits.maxOcrMs),
        PARSE_ERRORS.unreadable,
      );
      return read.ok ? ok({ mediaType, segments: ocrSegments(read.value) }) : read;
    },
  }));
}
