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

/** The text of a segment and where it came from; a stored `Chunk` has the same fields. */
export const SegmentFields = {
  text: z.string(),
  page: position.optional(),
  lineStart: position.optional(),
  lineEnd: position.optional(),
  cellRange: CellRange.optional(),
};

type SegmentLines = {
  readonly lineStart?: number | undefined;
  readonly lineEnd?: number | undefined;
};

/** A segment's line range runs forwards; `ParsedSegment` and `Chunk` both refine with it. */
export const LINES_IN_ORDER = [
  (s: SegmentLines) =>
    s.lineStart === undefined || s.lineEnd === undefined || s.lineEnd >= s.lineStart,
  "lineEnd must not come before lineStart",
] as const;

/**
 * One piece of text a parser extracted, with where it came from (BUILD-SPEC Appendix A, `Chunk`).
 * Lines and pages count from 1. The text is client evidence: it never reaches a log or disk
 * unencrypted.
 */
export const ParsedSegment = z.strictObject(SegmentFields).refine(...LINES_IN_ORDER);
export type ParsedSegment = z.infer<typeof ParsedSegment>;

/** What a parser returns for one file: the media type it parsed and the text it found. */
export const ParseOutput = z.strictObject({
  mediaType: MediaType,
  segments: z.array(ParsedSegment),
});
export type ParseOutput = z.infer<typeof ParseOutput>;
