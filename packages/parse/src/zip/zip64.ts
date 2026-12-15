/** The largest 32-bit field, which sends a Zip64-aware reader to the Zip64 extra field. */
export const U32_MAX = 0xffffffff;

/** The Zip64 extra field's id (APPNOTE 4.5.3), on central and local records alike. */
const ZIP64_EXTRA_ID = 0x0001;

/**
 * A 64-bit field as a number. One past 2^53 is beyond any count, size or offset a file under the
 * limits can hold, so it reads as Infinity: past every limit, never rounded down to fit one.
 */
export function u64(data: DataView, at: number): number {
  const value = data.getBigUint64(at, true);
  return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : Number.POSITIVE_INFINITY;
}

/** Where each Zip64 extra field of one record starts, and how long it is. */
export function zip64Fields(data: DataView, extraStart: number, extraEnd: number) {
  const fields: { at: number; length: number }[] = [];
  for (let at = extraStart; at + 4 <= extraEnd; ) {
    const length = data.getUint16(at + 2, true);
    if (at + 4 + length > extraEnd) break;
    if (data.getUint16(at, true) === ZIP64_EXTRA_ID) fields.push({ at: at + 4, length });
    at += 4 + length;
  }
  return fields;
}
