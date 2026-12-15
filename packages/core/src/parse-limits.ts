import { GB, KiB, MB } from "#src/units.ts";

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
  /**
   * Uncompressed bytes per compressed byte, for each archive entry and for the whole parsed file:
   * everything inflated or decoded at every level together, against the file's own size.
   */
  readonly maxCompressionRatio: number;
  /**
   * The one allowance over the ratio for a whole parsed file, so a tiny, repetitive file (a page
   * of blank cells) is not refused as a bomb. Added once to the whole-file bound, and the only
   * pool every entry above its own 100:1 draws its excess from: it never multiplies with entries
   * or archives (BUILD-SPEC, Parser isolation, note on the ratio grace).
   */
  readonly ratioGraceBytes: number;
  /** Levels of containment: a file inside a zip inside a zip inside a zip is at depth 3. */
  readonly maxNestingDepth: number;
  readonly maxPdfPages: number;
}

export const PARSE_LIMITS: ParseLimits = Object.freeze({
  maxFileBytes: 200 * MB,
  maxEntries: 10_000,
  maxTotalUncompressedBytes: 2 * GB,
  maxCompressionRatio: 100,
  ratioGraceBytes: 100 * KiB,
  maxNestingDepth: 3,
  maxPdfPages: 5_000,
});
