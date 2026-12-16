import { Inflate } from "fflate";

export const STORED = 0;
export const DEFLATED = 8;

/** Compressed bytes handed to the inflater at a time, so one step inflates to a few MB at most. */
const INPUT_STEP = 16 * 1024;

/**
 * Why an entry gave no data: `over` if it would inflate past its declared size (a lying header),
 * `corrupt` if the data is not valid, ends short of that size, or holds bytes after the end of
 * its deflate stream.
 */
export type InflateFailure = "over" | "corrupt";

/**
 * fflate's own state on an `Inflate` (0.8.4, `inflt`): `s.f` is 1 once the final block has begun,
 * `s.l` is set while a block is open, `s.p` is the bit position in `p`, the input not yet used.
 * fflate's typed API does not expose where a stream ends, so this is read only to fail closed: if
 * a release changes it, every deflated entry reads as corrupt, and the tests say so.
 */
interface InflaterState {
  readonly s?: { readonly f?: number; readonly l?: unknown; readonly p?: number };
  readonly p?: Uint8Array;
}

/**
 * True if the inflater's stream has ended (its final block is complete) on the last byte it was
 * given. A streaming reader (Java's `ZipInputStream`) steps to its next record from the real end
 * of a deflate stream, not from the entry's declared size, so bytes left after it could hold a
 * record the directory does not list. fflate ignores them; here they make the entry corrupt.
 */
function endsExactly(inflater: Inflate): boolean {
  const { s, p } = inflater as unknown as InflaterState;
  if (!hasEnded(inflater) || s?.p === undefined || p === undefined) return false;
  return p.byteLength === Math.ceil(s.p / 8);
}

/**
 * True once the inflater's stream has ended. Bytes pushed after that are never inflated, but
 * fflate still appends each push to the unused input and copies it again, which costs time
 * quadratic in their length; so inflating stops there (`inflateTo`).
 */
function hasEnded(inflater: Inflate): boolean {
  const { s } = inflater as unknown as InflaterState;
  return s?.f === 1 && !s.l;
}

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
      // The stream has ended with input still to push: bytes after it, so corrupt.
      if (end < compressed.byteLength && hasEnded(inflater)) return "corrupt";
    }
  } catch (cause) {
    return cause instanceof OverSize ? "over" : "corrupt";
  }
  return written === size && endsExactly(inflater) ? undefined : "corrupt";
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
