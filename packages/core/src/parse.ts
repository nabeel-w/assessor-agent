import { z } from "zod";

/**
 * A media type without parameters, such as `text/plain`: lowercase, as the parse sandbox and the
 * parser registry key it. Free text cannot pass, so a media type is safe to log.
 */
export const MediaType = z
  .string()
  .regex(/^[a-z0-9][a-z0-9.+-]{0,62}\/[a-z0-9][a-z0-9.+-]{0,126}$/, "invalid media type");
export type MediaType = z.infer<typeof MediaType>;

const position = z.int().positive();

/** A spreadsheet cell or range in A1 notation, such as `B2` or `A1:C10`. */
const CellRange = z.string().regex(/^[A-Z]{1,3}[1-9]\d{0,6}(?::[A-Z]{1,3}[1-9]\d{0,6})?$/);

/**
 * One piece of text a parser extracted, with where it came from (BUILD-SPEC Appendix A, `Chunk`).
 * Lines and pages count from 1. The text is client evidence: it never reaches a log or disk
 * unencrypted.
 */
export const ParsedSegment = z
  .strictObject({
    text: z.string(),
    page: position.optional(),
    lineStart: position.optional(),
    lineEnd: position.optional(),
    cellRange: CellRange.optional(),
  })
  .refine(
    (s) => s.lineStart === undefined || s.lineEnd === undefined || s.lineEnd >= s.lineStart,
    "lineEnd must not come before lineStart",
  );
export type ParsedSegment = z.infer<typeof ParsedSegment>;

/** What a parser returns for one file: the media type it parsed and the text it found. */
export const ParseOutput = z.strictObject({
  mediaType: MediaType,
  segments: z.array(ParsedSegment),
});
export type ParseOutput = z.infer<typeof ParseOutput>;
