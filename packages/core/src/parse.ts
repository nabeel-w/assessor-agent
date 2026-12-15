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

/**
 * Characters no name may hold: a backslash; any control character, C0, DEL and C1 (`Cc`); any
 * format character (`Cf`: bidi overrides and isolates such as U+202E and U+2066, zero-width
 * characters, the byte-order mark); a lone surrogate (`Cs`); and the line and paragraph
 * separators U+2028 and U+2029 (`Zl`, `Zp`). Each can make a name show as something it is not
 * (`invoice\u202Efdp.exe` shows as `invoiceexe.pdf`) or break the line it is shown on.
 */
const UNSAFE_CHARACTER = /[\\\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

/** True if `name` is a safe relative path: no traversal, root, drive or unsafe character. */
function isSafeRelativePath(name: string): boolean {
  if (UNSAFE_CHARACTER.test(name) || /^[A-Za-z]:/.test(name)) return false;
  return name.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/**
 * The name of a file inside an archive or email, as the archive gives it: a relative path with
 * `/` between folders. Names that could climb out of a folder, start at a root or drive, use a
 * backslash, or hold a control, format or line-separator character (NUL, C1 controls, bidi
 * overrides and isolates, zero-width characters, U+2028 and U+2029) are refused, also after NFKC
 * normalisation, which folds look-alikes such as a fullwidth full stop into their ASCII form.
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
 * its type, an encrypted or unknown compression method, a link); `failed` (its parser could not
 * read it); `refused` (its name broke the `EntryName` rules, so it was neither read nor named).
 */
export const EntryStatus = z.enum(["parsed", "unsupported", "failed", "refused"]);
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
 * A file of a type no parser reads (an image before OCR, unknown binary) comes back with its
 * type and no segments.
 */
export const ParseOutput = z.strictObject({
  mediaType: MediaType,
  declaredMediaType: MediaType.optional(),
  segments: z.array(ParsedSegment),
  entries: z.array(ParsedEntry).max(PARSE_LIMITS.maxEntries).optional(),
});
export type ParseOutput = z.infer<typeof ParseOutput>;
