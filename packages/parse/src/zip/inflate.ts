import { Inflate } from "fflate";

export const STORED = 0;
export const DEFLATED = 8;

/** Compressed bytes handed to the inflater at a time, so one step inflates to a few MB at most. */
const INPUT_STEP = 16 * 1024;

/** Thrown from the output handler to stop inflating as soon as the output passes its size. */
class OverSize extends Error {}

/**
 * Inflates one entry to exactly `size` bytes, or returns undefined: when the data is corrupt,
 * when it ends short of `size`, or as soon as it would go past `size`. The declared size is
 * never trusted to be true, only enforced: inflating stops at it, so a lying header costs at
 * most `size` bytes and one step of output.
 */
export function inflateExactly(
  compressed: Uint8Array,
  method: number,
  size: number,
): Uint8Array | undefined {
  if (method === STORED) return compressed.byteLength === size ? compressed : undefined;
  const output = new Uint8Array(size);
  let written = 0;
  const inflater = new Inflate((chunk) => {
    if (chunk.byteLength > size - written) throw new OverSize();
    output.set(chunk, written);
    written += chunk.byteLength;
  });
  try {
    for (let at = 0; at < compressed.byteLength || at === 0; at += INPUT_STEP) {
      const end = Math.min(at + INPUT_STEP, compressed.byteLength);
      inflater.push(compressed.subarray(at, end), end === compressed.byteLength);
    }
  } catch {
    return undefined;
  }
  return written === size ? output : undefined;
}
