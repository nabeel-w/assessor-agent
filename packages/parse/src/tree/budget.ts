import type { ParseLimits } from "@aa/core";

/**
 * What one parse may still expand into, shared by every container in the tree of one file: a
 * zip inside an email inside a zip draws on the same entry count and uncompressed bytes.
 */
export class ExpansionBudget {
  readonly limits: ParseLimits;
  #entries = 0;
  #bytes = 0;

  constructor(limits: ParseLimits) {
    this.limits = limits;
  }

  /** Counts one more file inside; false once the tree would hold more than `maxEntries`. */
  takeEntry(): boolean {
    if (this.#entries >= this.limits.maxEntries) return false;
    this.#entries += 1;
    return true;
  }

  /** Reserves `count` uncompressed bytes; false, reserving nothing, if they do not fit. */
  takeBytes(count: number): boolean {
    if (count > this.limits.maxTotalUncompressedBytes - this.#bytes) return false;
    this.#bytes += count;
    return true;
  }
}
