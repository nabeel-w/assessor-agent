/** A value that goes into a hash or a signed message. */
export type Field = string | number | Uint8Array | null;

const TAG = { null: 0x00, integer: 0x01, text: 0x02, bytes: 0x03 } as const;
const HEADER_BYTES = 5;

function tagged(field: Field): readonly [tag: number, body: Uint8Array] {
  if (field === null) return [TAG.null, new Uint8Array()];
  if (field instanceof Uint8Array) return [TAG.bytes, field];
  if (typeof field === "number") {
    if (!Number.isSafeInteger(field)) throw new TypeError("Only safe integers can be encoded");
    return [TAG.integer, new TextEncoder().encode(String(field))];
  }
  return [TAG.text, new TextEncoder().encode(field)];
}

/**
 * The one canonical encoding of a list of fields for hashing and signing: each field is a type
 * byte, its length as a 4-byte big-endian integer, then its bytes (integers as decimal text,
 * text as UTF-8). Every field is delimited and typed, so two different lists never encode to the
 * same bytes: `"1"` differs from `1`, and no field can run into the next.
 */
export function encodeFields(fields: readonly Field[]): Uint8Array<ArrayBuffer> {
  const parts = fields.map(tagged);
  const total = parts.reduce((sum, [, body]) => sum + HEADER_BYTES + body.byteLength, 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let offset = 0;
  for (const [tag, body] of parts) {
    view.setUint8(offset, tag);
    view.setUint32(offset + 1, body.byteLength);
    out.set(body, offset + HEADER_BYTES);
    offset += HEADER_BYTES + body.byteLength;
  }
  return out;
}

/** True for a value SQLite can return from a column, as `Field` encodes it. */
export const isField = (value: unknown): value is Field =>
  value === null ||
  value instanceof Uint8Array ||
  typeof value === "string" ||
  (typeof value === "number" && Number.isSafeInteger(value));
