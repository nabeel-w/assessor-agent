/**
 * Length-prefixed framing for the parse sandbox's stdio: each frame is a 4-byte big-endian
 * unsigned length followed by that many bytes. Decoding is strict: the buffer must hold exactly
 * the expected number of whole frames and nothing else.
 */

export const FRAME_PREFIX_BYTES = 4;
export const MAX_FRAME_BYTES = 0xffff_ffff;

/** The 4-byte length prefix for a payload of `length` bytes. */
export function framePrefix(length: number): Uint8Array {
  if (!Number.isInteger(length) || length < 0 || length > MAX_FRAME_BYTES) {
    throw new RangeError("frame length out of range");
  }
  const prefix = new Uint8Array(FRAME_PREFIX_BYTES);
  new DataView(prefix.buffer).setUint32(0, length);
  return prefix;
}

/** One frame as a single buffer. For large payloads, pass the prefix and payload separately. */
export function encodeFrame(payload: Uint8Array): Uint8Array {
  const frame = new Uint8Array(FRAME_PREFIX_BYTES + payload.byteLength);
  frame.set(framePrefix(payload.byteLength));
  frame.set(payload, FRAME_PREFIX_BYTES);
  return frame;
}

/**
 * Splits `buffer` into exactly `count` frames (views, not copies). Returns undefined when a
 * frame is cut short, a length runs past the end, or bytes are left over.
 */
export function decodeFrames(buffer: Uint8Array, count: number): Uint8Array[] | undefined {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const frames: Uint8Array[] = [];
  let offset = 0;
  while (frames.length < count) {
    if (buffer.byteLength - offset < FRAME_PREFIX_BYTES) return undefined;
    const length = view.getUint32(offset);
    offset += FRAME_PREFIX_BYTES;
    if (buffer.byteLength - offset < length) return undefined;
    frames.push(buffer.subarray(offset, offset + length));
    offset += length;
  }
  return offset === buffer.byteLength ? frames : undefined;
}
