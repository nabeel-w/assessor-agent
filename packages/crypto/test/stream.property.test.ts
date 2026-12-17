import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { FILE_CHUNK_BYTES } from "#src/stream.ts";
import { expectErr, unwrap } from "./support/bytes.ts";
import {
  concat,
  decryptBytes,
  encryptBytes,
  patternBytes,
  randomFileKey,
  splitFile,
} from "./support/stream.ts";

const C = FILE_CHUNK_BYTES;
const key = await randomFileKey();
const DECRYPT_FAILED = "SECURITY_DECRYPT_FAILED";

/** File lengths up to four chunks, weighted towards the chunk boundaries. */
const lengths = fc.oneof(
  fc.integer({ min: 0, max: 4 * C }),
  fc
    .tuple(fc.integer({ min: 0, max: 4 }), fc.integer({ min: -2, max: 2 }))
    .map(([chunks, offset]) => Math.max(0, chunks * C + offset)),
);
const pieceSizes = fc.integer({ min: 1, max: 2 * C });
const files = fc
  .record({ length: lengths, seed: fc.nat(), pieceBytes: pieceSizes })
  .map(({ length, seed, pieceBytes }) => ({ plaintext: patternBytes(length, seed), pieceBytes }));
const identity = (chunks: number) => Array.from({ length: chunks }, (_, i) => i).join();
/** A file of two to four chunks, and any other sequence of its chunk indexes. */
const rearrangements = fc.integer({ min: 2, max: 4 }).chain((chunks) =>
  fc.record({
    plaintext: fc
      .tuple(fc.integer({ min: (chunks - 1) * C + 1, max: chunks * C }), fc.nat())
      .map(([length, seed]) => patternBytes(length, seed)),
    order: fc
      .array(fc.nat({ max: chunks - 1 }), { minLength: 1, maxLength: 6 })
      .filter((order) => order.join() !== identity(chunks)),
  }),
);

describe("STREAM properties", () => {
  test("decrypt(encrypt(p)) is p for any length and any source piece sizes", async () => {
    await fc.assert(
      fc.asyncProperty(files, pieceSizes, async ({ plaintext, pieceBytes }, decryptPieces) => {
        const file = await encryptBytes(key, plaintext, pieceBytes);
        expect(unwrap(await decryptBytes(key, file, decryptPieces))).toEqual(plaintext);
      }),
      { numRuns: 60 },
    );
  });

  test("changing any single byte, header included, fails", async () => {
    await fc.assert(
      fc.asyncProperty(files, fc.nat(), fc.integer({ min: 1, max: 255 }), async (f, at, xor) => {
        const file = await encryptBytes(key, f.plaintext);
        const position = at % file.byteLength;
        file[position] = (file[position] ?? 0) ^ xor;
        expectErr(await decryptBytes(key, file, f.pieceBytes), DECRYPT_FAILED);
      }),
      { numRuns: 200 },
    );
  });

  test("truncating at any byte, or appending any bytes, fails", async () => {
    await fc.assert(
      fc.asyncProperty(
        files,
        fc.nat(),
        fc.uint8Array({ minLength: 1, maxLength: 64 }),
        async (f, at, suffix) => {
          const file = await encryptBytes(key, f.plaintext);
          const cut = file.subarray(0, at % file.byteLength);
          expectErr(await decryptBytes(key, cut, f.pieceBytes), DECRYPT_FAILED);
          expectErr(await decryptBytes(key, concat([file, suffix])), DECRYPT_FAILED);
        },
      ),
      { numRuns: 150 },
    );
  });

  test("any reordering, duplication or removal of chunks fails", async () => {
    await fc.assert(
      fc.asyncProperty(rearrangements, async ({ plaintext, order }) => {
        const { header, chunks } = splitFile(await encryptBytes(key, plaintext));
        const rearranged = concat([header, ...order.map((i) => chunks[i] as Uint8Array)]);
        expectErr(await decryptBytes(key, rearranged), DECRYPT_FAILED);
      }),
      { numRuns: 150 },
    );
  });
});
