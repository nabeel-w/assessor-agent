import { join } from "node:path";
import type { ParseOutput } from "@aa/core";
import { createParsers, MEDIA, mediaTypeForName } from "@aa/parse";
import { PACK_DIR } from "./fixtures.ts";

/**
 * Pack files read as ingest reads them: through the same parsers its sandbox runs, by the media
 * type the file's name declares.
 */

const parsers = new Map(createParsers().map((parser) => [parser.mediaType, parser]));

/** The media types that come back as "needs OCR" without the OCR pack. */
export const IMAGE_TYPES: ReadonlySet<string> = new Set([MEDIA.png, MEDIA.tiff]);

/** The media type a pack file's name declares. */
export const declaredType = (path: string): string => mediaTypeForName(path) ?? MEDIA.unknown;

/** Parses one pack file; throws, failing the test, when it has no parser or does not parse. */
export async function parsePackFile(path: string): Promise<ParseOutput> {
  const declared = declaredType(path);
  const parser = parsers.get(declared);
  if (parser === undefined) throw new Error(`no parser for ${declared}`);
  const result = await parser.parse(await Bun.file(join(PACK_DIR, path)).bytes());
  if (!result.ok) throw new Error(`${path} did not parse: ${result.error.code}`);
  return result.value;
}

/** Every segment's text, of the file and of the files inside it, as chunks would hold them. */
export const segmentTexts = (output: ParseOutput): string[] => [
  ...output.segments.map((s) => s.text),
  ...(output.entries ?? []).flatMap((entry) => entry.segments.map((s) => s.text)),
];
