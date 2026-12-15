import {
  type MediaType,
  ok,
  PARSE_LIMITS,
  type ParseLimits,
  type ParseOutput,
  type ParserPort,
  type Result,
} from "@aa/core";
import { csvParser } from "#src/csv.ts";
import { docxParser } from "#src/docx.ts";
import { parseEml } from "#src/email/eml-parser.ts";
import { parseMsg } from "#src/email/msg-parser.ts";
import { markdownParser } from "#src/markdown.ts";
import { MEDIA } from "#src/media-types.ts";
import { pdfParser } from "#src/pdf.ts";
import { resolveMediaType } from "#src/sniff.ts";
import { textPlainParser } from "#src/text-plain.ts";
import { ExpansionBudget } from "#src/tree/budget.ts";
import type { ContainerParser } from "#src/tree/context.ts";
import { canParse, parseResolved, type Walk } from "#src/tree/walk.ts";
import { xlsxParser } from "#src/xlsx.ts";
import { parseZip } from "#src/zip/zip-parser.ts";

/**
 * Parsers of single files, one per media type, each in its own file; they never see what is
 * inside another file. They are never registered on their own: `createParsers` puts sniffing in
 * front of them, and a zip-based one (DOCX, XLSX) is handed only the canonical copy of a zip that
 * passed the zip checks (`ZIP_FAMILY`).
 */
export const LEAF_PARSERS: readonly ParserPort[] = [
  textPlainParser,
  markdownParser,
  csvParser,
  pdfParser,
  docxParser,
  xlsxParser,
];

/** Parsers of files that hold other files. */
export const CONTAINER_PARSERS: ReadonlyMap<MediaType, ContainerParser> = new Map([
  [MEDIA.zip, parseZip],
  [MEDIA.eml, parseEml],
  [MEDIA.msg, parseMsg],
]);

/**
 * Parses one top-level file the caller claims is `declared`: the bytes are sniffed, the claim
 * only recorded, and archives and messages are opened down to the nesting limit, all inside the
 * limits given. `application/octet-stream` claims nothing.
 */
export async function parseFileBytes(
  bytes: Uint8Array,
  declared: MediaType,
  leaves: readonly ParserPort[] = LEAF_PARSERS,
  limits: ParseLimits = PARSE_LIMITS,
): Promise<Result<ParseOutput>> {
  const walk: Walk = {
    budget: new ExpansionBudget(limits, bytes.byteLength),
    containers: CONTAINER_PARSERS,
    leaves: new Map(leaves.map((parser) => [parser.mediaType, parser])),
  };
  const resolved = resolveMediaType(bytes, declared, canParse(walk));
  const parsed = await parseResolved(bytes, resolved, walk, []);
  if (!parsed.ok) return parsed;
  const { segments, entries } = parsed.value;
  return ok(
    walk.containers.has(resolved.mediaType) || entries.length > 0
      ? { ...resolved, segments, entries }
      : { ...resolved, segments },
  );
}

/**
 * The parsers the sandbox worker registers: one per media type that can be claimed, each of
 * which sniffs the bytes it is given rather than trusting the claim it was chosen by.
 */
export function createParsers(
  leaves: readonly ParserPort[] = LEAF_PARSERS,
  limits: ParseLimits = PARSE_LIMITS,
): ParserPort[] {
  const claimable = new Set<MediaType>([
    ...leaves.map((parser) => parser.mediaType),
    ...CONTAINER_PARSERS.keys(),
    MEDIA.unknown,
  ]);
  return [...claimable].map((mediaType) => ({
    mediaType,
    parse: (bytes) => parseFileBytes(bytes, mediaType, leaves, limits),
  }));
}
