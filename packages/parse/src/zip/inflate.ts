import { Inflate } from "fflate";

export const STORED = 0;
export const DEFLATED = 8;

/** Compressed bytes handed to the inflater at a time, so one step inflates to a few MB at most. */
const INPUT_STEP = 16 * 1024;

/**
 * Why an entry gave no data: `over` if it would inflate past its declared size (a lying header),
 * `corrupt` if the data is not valid or ends short of that size.
 */
export type InflateFailure = "over" | "corrupt";

/** Thrown from the output handler to stop inflating as soon as the output passes its size. */
class OverSize extends Error {}

/**
 * Inflates one entry, handing each piece of output to `take`, and stops as soon as the output
 * would pass `size`. The declared size is never trusted to be true, only enforced: a lying header
 * costs at most `size` bytes and one step of output.
 */
function inflateTo(
  compressed: Uint8Array,
  method: number,
  size: number,
  take: (chunk: Uint8Array, at: number) => void,
): InflateFailure | undefined {
  if (method === STORED) {
    if (compressed.byteLength > size) return "over";
    if (compressed.byteLength < size) return "corrupt";
    take(compressed, 0);
    return undefined;
  }
  // A deflate stream holds at least its final block, so no compressed bytes is no stream at all.
  if (compressed.byteLength === 0) return "corrupt";
  let written = 0;
  const inflater = new Inflate((chunk) => {
    if (chunk.byteLength > size - written) throw new OverSize();
    take(chunk, written);
    written += chunk.byteLength;
  });
  try {
    for (let at = 0; at < compressed.byteLength; at += INPUT_STEP) {
      const end = Math.min(at + INPUT_STEP, compressed.byteLength);
      inflater.push(compressed.subarray(at, end), end === compressed.byteLength);
    }
  } catch (cause) {
    return cause instanceof OverSize ? "over" : "corrupt";
  }
  return written === size ? undefined : "corrupt";
}

/** Inflates one entry to exactly `size` bytes, or says why it cannot. */
export function inflateExactly(
  compressed: Uint8Array,
  method: number,
  size: number,
): Uint8Array | InflateFailure {
  if (method === STORED) return inflateTo(compressed, method, size, () => {}) ?? compressed;
  const output = new Uint8Array(size);
  return inflateTo(compressed, method, size, (chunk, at) => output.set(chunk, at)) ?? output;
}

/**
 * Inflates one entry only to measure it, keeping nothing: undefined if it is exactly `size`
 * bytes, else why not. What a leaf parser (JSZip, under mammoth or hucre) will inflate is
 * measured this way first, because those do not stop at the declared size.
 */
export const measureInflated = (
  compressed: Uint8Array,
  method: number,
  size: number,
): InflateFailure | undefined => inflateTo(compressed, method, size, () => {});
