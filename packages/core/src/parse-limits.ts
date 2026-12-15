/**
 * The spec writes these limits in decimal units ("200 MB per file", "2 GB total uncompressed") and
 * spells out binary units where it means them ("64 MiB"), so MB and GB here are 10^6 and 10^9.
 */
const MB = 1_000_000;
const GB = 1_000_000_000;

/**
 * Hard limits on one parse (BUILD-SPEC, Data security, Parser isolation). The archive limits hold
 * for the whole tree of one file: entries and uncompressed bytes are counted across every nested
 * archive and email attachment, not per container.
 */
export interface ParseLimits {
  /** Size of one file, and of each file inside an archive or email. */
  readonly maxFileBytes: number;
  /** Files inside one parsed file, at every nesting level together. */
  readonly maxEntries: number;
  /** Bytes inflated or decoded from archives and attachments, at every level together. */
  readonly maxTotalUncompressedBytes: number;
  /** Uncompressed bytes per compressed byte, for each archive entry and each archive. */
  readonly maxCompressionRatio: number;
  /** Levels of containment: a file inside a zip inside a zip inside a zip is at depth 3. */
  readonly maxNestingDepth: number;
  readonly maxPdfPages: number;
}

export const PARSE_LIMITS: ParseLimits = Object.freeze({
  maxFileBytes: 200 * MB,
  maxEntries: 10_000,
  maxTotalUncompressedBytes: 2 * GB,
  maxCompressionRatio: 100,
  maxNestingDepth: 3,
  maxPdfPages: 5_000,
});
