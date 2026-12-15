import { andThen, type MediaType, ok, type ParsedSegment, type ParserPort } from "@aa/core";
import { decodeText } from "#src/text/decode.ts";

/** A parser for a text format: decode strictly, then split the text into segments. */
export function textParser(
  mediaType: MediaType,
  toSegments: (text: string) => ParsedSegment[],
): ParserPort {
  return {
    mediaType,
    async parse(bytes) {
      return andThen(decodeText(bytes), (text) => ok({ mediaType, segments: toSegments(text) }));
    },
  };
}
