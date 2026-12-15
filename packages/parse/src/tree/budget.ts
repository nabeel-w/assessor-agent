import type { ParseLimits } from "@aa/core";

/**
 * What one parse may still expand into, shared by every container in the tree of one file: a
 * zip inside an email inside a zip draws on the same entry count, the same uncompressed bytes and
 * the same compression ratio. The ratio holds for the whole file: everything inflated or decoded
 * at every level together may be at most `maxCompressionRatio` times the file's own size, plus
 * `ratioGraceBytes` once. That one grace is also the only pool an entry above its own ratio may
 * draw its excess from, so no number of entries, archives or levels multiplies it.
 */
export class ExpansionBudget {
  readonly limits: ParseLimits;
  #entries = 0;
  #bytes = 0;
  #grace: number;
  readonly #maxBytes: number;

  /** `inputBytes` is the size of the top-level file, the one the caller handed in. */
  constructor(limits: ParseLimits, inputBytes: number) {
    this.limits = limits;
    this.#grace = limits.ratioGraceBytes;
    this.#maxBytes = Math.min(
      limits.maxTotalUncompressedBytes,
      inputBytes * limits.maxCompressionRatio + limits.ratioGraceBytes,
    );
  }

  /** Counts one more file inside; false once the tree would hold more than `maxEntries`. */
  takeEntry(): boolean {
    if (this.#entries >= this.limits.maxEntries) return false;
    this.#entries += 1;
    return true;
  }

  /**
   * Reserves `count` uncompressed bytes against both the total and the whole-file ratio; false,
   * reserving nothing, if they do not fit.
   */
  takeBytes(count: number): boolean {
    if (count > this.#maxBytes - this.#bytes) return false;
    this.#bytes += count;
    return true;
  }

  /**
   * Holds one archive entry to the ratio: true if `size` uncompressed bytes from `compressed`
   * bytes is within it, or if what is over fits what is left of the file's one grace, which it
   * then uses up. False, using nothing, otherwise.
   */
  takeEntryRatio(size: number, compressed: number): boolean {
    const excess = size - compressed * this.limits.maxCompressionRatio;
    if (excess <= 0) return true;
    if (excess > this.#grace) return false;
    this.#grace -= excess;
    return true;
  }
}
