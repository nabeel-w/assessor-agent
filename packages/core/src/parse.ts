import { z } from "zod";
import { PARSE_LIMITS } from "#src/parse-limits.ts";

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
 * Lines and pages count from 1. `confidence` is given only for text read by OCR: the OCR
 * engine's mean confidence in the segment's words, from 0 to 100. The text is client evidence:
 * it never reaches a log or disk unencrypted.
 */
export const ParsedSegment = z
  .strictObject({ ...SegmentFields, confidence: z.number().min(0).max(100).optional() })
  .refine(...LINES_IN_ORDER);
export type ParsedSegment = z.infer<typeof ParsedSegment>;

/**
 * Characters no name may hold: a backslash; any control character, C0, DEL and C1 (`Cc`); any
 * format character (`Cf`: bidi overrides and isolates such as U+202E and U+2066, zero-width
 * characters, the byte-order mark); a lone surrogate (`Cs`); private-use and unassigned code
 * points (`Co`, `Cn`), which no font can be trusted to show; the line and paragraph separators
 * U+2028 and U+2029 (`Zl`, `Zp`); and the blank letters and symbols that show as nothing: the
 * Hangul fillers U+115F, U+1160, U+3164 and U+FFA0, and the Braille blank U+2800. Each can make a
 * name show as something it is not (`invoice\u202Efdp.exe` shows as `invoiceexe.pdf`) or break
 * the line it is shown on.
 */
const UNSAFE_CHARACTER =
  /[\\\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\u115F\u1160\u3164\uFFA0\u2800]/u;

/**
 * Spacing no name part may have: a space character (`Zs`, U+0020 included) at its start or end,
 * or two in a row, which can push the real extension out of view (`invoice.pdf` and sixty spaces
 * before `.exe`). One space between words is fine.
 */
const UNSAFE_SPACING = /^\p{Zs}|\p{Zs}$|\p{Zs}{2}/u;

/** True if `name` is a safe relative path: no traversal, root, drive or unsafe character. */
function isSafeRelativePath(name: string): boolean {
  if (UNSAFE_CHARACTER.test(name) || /^[A-Za-z]:/.test(name)) return false;
  return name
    .split("/")
    .every((part) => part !== "" && part !== "." && part !== ".." && !UNSAFE_SPACING.test(part));
}

/**
 * The name of a file inside an archive or email, as the archive gives it: a relative path with
 * `/` between folders. Names that could climb out of a folder, start at a root or drive, use a
 * backslash, hold a control, format, private-use, unassigned, line-separator or blank character
 * (NUL, C1 controls, bidi overrides and isolates, zero-width characters, U+2028 and U+2029,
 * Hangul fillers, the Braille blank), or have a part that starts or ends with a space or holds
 * two in a row, are refused, also after NFKC normalisation, which folds look-alikes such as a
 * fullwidth full stop into their ASCII form and every other space into U+0020.
 */
export const EntryName = z
  .string()
  .min(1)
  .max(1024)
  .refine(
    (name) => isSafeRelativePath(name) && isSafeRelativePath(name.normalize("NFKC")),
    "unsafe entry name",
  );
export type EntryName = z.infer<typeof EntryName>;

/**
 * What became of one file inside an archive or email: `parsed`; `unsupported` (no parser for
 * its type, an encrypted or unknown compression method, a link); `needs_ocr` (an image, not
 * read because this build has no OCR pack); `failed` (its parser could not read it); `refused`
 * (its name broke the `EntryName` rules, so it was neither read nor named).
 */
export const EntryStatus = z.enum(["parsed", "unsupported", "needs_ocr", "failed", "refused"]);
export type EntryStatus = z.infer<typeof EntryStatus>;

/**
 * One file found inside the parsed file, at any nesting level. `path` holds its name in each
 * container from the outside in, so `["a.zip", "b/c.txt"]` is `b/c.txt` inside `a.zip` inside
 * the parsed file. `mediaType` is what its bytes are; `declaredMediaType` is what its name or
 * email part claimed, given only when the two differ. `sizeBytes` is given for files that were
 * read, never for refused or unread ones.
 */
export const ParsedEntry = z
  .strictObject({
    path: z.array(EntryName).min(1).max(PARSE_LIMITS.maxNestingDepth),
    status: EntryStatus,
    mediaType: MediaType,
    declaredMediaType: MediaType.optional(),
    sizeBytes: z.int().nonnegative().max(PARSE_LIMITS.maxFileBytes).optional(),
    segments: z.array(ParsedSegment),
  })
  .refine(
    (e) => e.status !== "refused" || (e.sizeBytes === undefined && e.segments.length === 0),
    "a refused entry is never read, so it has no size or text",
  );
export type ParsedEntry = z.infer<typeof ParsedEntry>;

/**
 * What a parser returns for one file: the media type its bytes are (sniffed, never taken from
 * the name), the text it found, and, for archives and emails, every file inside. The caller's
 * claimed type comes back as `declaredMediaType` only when it differs from what the bytes are.
 * A file of a type no parser reads (unknown binary) comes back with its type and no segments; an
 * image that was not read because this build has no OCR pack also has `status: "needs_ocr"`.
 */
export const ParseOutput = z.strictObject({
  mediaType: MediaType,
  declaredMediaType: MediaType.optional(),
  status: EntryStatus.extract(["needs_ocr"]).optional(),
  segments: z.array(ParsedSegment),
  entries: z.array(ParsedEntry).max(PARSE_LIMITS.maxEntries).optional(),
});
export type ParseOutput = z.infer<typeof ParseOutput>;
