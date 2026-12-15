import fc from "fast-check";
import { unzipSync } from "fflate";
import { storedZip } from "./zip-builder.ts";

/** One edit to a file: overwrite, insert or delete bytes at a position (taken modulo its size). */
type Edit =
  | { readonly kind: "set"; readonly at: number; readonly byte: number }
  | { readonly kind: "insert"; readonly at: number; readonly bytes: Uint8Array }
  | { readonly kind: "delete"; readonly at: number; readonly length: number };

const edit: fc.Arbitrary<Edit> = fc.oneof(
  fc.record({ kind: fc.constant("set" as const), at: fc.nat(), byte: fc.nat(255) }),
  fc.record({
    kind: fc.constant("insert" as const),
    at: fc.nat(),
    bytes: fc.uint8Array({ minLength: 1, maxLength: 64 }),
  }),
  fc.record({ kind: fc.constant("delete" as const), at: fc.nat(), length: fc.nat(256) }),
);

function apply(bytes: Uint8Array, change: Edit): Uint8Array {
  const at = bytes.byteLength === 0 ? 0 : change.at % bytes.byteLength;
  if (change.kind === "set") {
    const out = bytes.slice();
    if (out.byteLength > 0) out[at] = change.byte;
    return out;
  }
  if (change.kind === "insert") {
    return Buffer.concat([bytes.subarray(0, at), change.bytes, bytes.subarray(at)]);
  }
  return Buffer.concat([bytes.subarray(0, at), bytes.subarray(at + change.length)]);
}

/** A valid file with up to `maxEdits` random edits, optionally cut short: structure-aware fuzzing. */
function mutatedBytes(original: Uint8Array, maxEdits = 8): fc.Arbitrary<Uint8Array> {
  return fc
    .record({
      edits: fc.array(edit, { minLength: 1, maxLength: maxEdits }),
      // Cut short in about one case in four.
      keep: fc.oneof(
        { weight: 3, arbitrary: fc.constant(undefined) },
        { weight: 1, arbitrary: fc.nat() },
      ),
    })
    .map(({ edits, keep }) => {
      const mutated = edits.reduce(apply, original);
      return keep === undefined ? mutated : mutated.subarray(0, keep % (mutated.byteLength + 1));
    });
}

/** Garbage: random bytes, sometimes behind a format's own magic number so its reader goes deeper. */
function garbageBytes(prefix: Uint8Array): fc.Arbitrary<Uint8Array> {
  return fc
    .tuple(fc.boolean(), fc.uint8Array({ maxLength: 2048 }))
    .map(([withPrefix, bytes]) => (withPrefix ? Buffer.concat([prefix, bytes]) : bytes));
}

/**
 * A zip whose entries are kept but one of them is mutated, stored again with valid checksums:
 * fuzzes the XML inside a DOCX or XLSX rather than the zip layer.
 */
function mutatedZipEntry(original: Uint8Array): fc.Arbitrary<Uint8Array> {
  const entries = Object.entries(unzipSync(original));
  return fc
    .nat(Math.max(entries.length - 1, 0))
    .chain((index) => {
      const [, data] = entries[index] ?? ["", new Uint8Array()];
      return mutatedBytes(data, 4).map((mutated) => ({ index, mutated }));
    })
    .map(({ index, mutated }) =>
      storedZip(
        Object.fromEntries(entries.map(([path, data], i) => [path, i === index ? mutated : data])),
      ),
    );
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];

/**
 * Fuzz inputs for a parser, from one of its valid files: garbage (sometimes behind the file's own
 * first bytes), the file with random edits, and for a zip-based format, the file with one entry
 * edited and the zip rebuilt.
 */
export function fuzzInputs(original: Uint8Array): fc.Arbitrary<Uint8Array> {
  const isZip = ZIP_MAGIC.every((byte, i) => original[i] === byte);
  return fc.oneof(
    garbageBytes(original.subarray(0, 8)),
    mutatedBytes(original),
    ...(isZip ? [mutatedZipEntry(original)] : []),
  );
}
