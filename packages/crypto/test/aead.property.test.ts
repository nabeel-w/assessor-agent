import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { type ColumnContext, columnAssociatedData } from "#src/ad.ts";
import { open, seal } from "#src/aead.ts";
import { expectErr, flipBit, rawAd, unwrap } from "./support/bytes.ts";
import { randomAeadKey } from "./support/keys.ts";

const key = await randomAeadKey();
const plaintexts = fc.uint8Array({ maxLength: 2048 }).map((bytes) => new Uint8Array(bytes));
const identifiers = fc.stringMatching(/^[a-z][a-z0-9_]{0,20}$/);
const contexts: fc.Arbitrary<ColumnContext> = fc.record({
  table: identifiers,
  column: identifiers,
  rowId: fc.uuid({ version: 7 }),
  schemaVersion: fc.integer({ min: 1, max: 1000 }),
});

/** A sealed blob, its plaintext and context, and an index of one of its bits. */
const sealedWithBit = fc
  .tuple(plaintexts, contexts, fc.nat())
  .map(([plaintext, context, n]) => ({ plaintext, context, n }));

describe("AEAD properties", () => {
  test("open(seal(p)) is p for any plaintext and context", async () => {
    await fc.assert(
      fc.asyncProperty(plaintexts, contexts, async (plaintext, context) => {
        const ad = columnAssociatedData(context);
        const sealed = unwrap(await seal(key, plaintext, ad));
        expect(unwrap(await open(key, sealed, ad))).toEqual(plaintext);
      }),
      { numRuns: 300 },
    );
  });

  test("flipping any bit of the blob (version, nonce, ciphertext or tag) fails", async () => {
    await fc.assert(
      fc.asyncProperty(sealedWithBit, async ({ plaintext, context, n }) => {
        const ad = columnAssociatedData(context);
        const sealed = unwrap(await seal(key, plaintext, ad));
        const tampered = flipBit(sealed, n % (sealed.byteLength * 8));
        expectErr(await open(key, tampered, ad), "SECURITY_DECRYPT_FAILED");
      }),
      { numRuns: 1000 },
    );
  });

  test("every single-bit flip of one blob fails, exhaustively", async () => {
    const ad = columnAssociatedData({
      table: "rfi",
      column: "question",
      rowId: "7",
      schemaVersion: 2,
    });
    const sealed = unwrap(await seal(key, new Uint8Array(24).fill(0x41), ad));
    for (let bit = 0; bit < sealed.byteLength * 8; bit++) {
      expectErr(await open(key, flipBit(sealed, bit), ad), "SECURITY_DECRYPT_FAILED");
    }
  });

  test("flipping any bit of the associated data fails", async () => {
    await fc.assert(
      fc.asyncProperty(sealedWithBit, async ({ plaintext, context, n }) => {
        const ad = columnAssociatedData(context);
        const sealed = unwrap(await seal(key, plaintext, ad));
        const tamperedAd = rawAd(flipBit(ad, n % (ad.byteLength * 8)));
        expectErr(await open(key, sealed, tamperedAd), "SECURITY_DECRYPT_FAILED");
      }),
      { numRuns: 500 },
    );
  });

  test("a blob cannot be opened under another table, column, row or schema version", async () => {
    await fc.assert(
      fc.asyncProperty(plaintexts, contexts, contexts, async (plaintext, from, to) => {
        fc.pre(JSON.stringify(from) !== JSON.stringify(to));
        const sealed = unwrap(await seal(key, plaintext, columnAssociatedData(from)));
        expectErr(await open(key, sealed, columnAssociatedData(to)), "SECURITY_DECRYPT_FAILED");
      }),
      { numRuns: 300 },
    );
  });

  test("truncating or extending a blob fails", async () => {
    await fc.assert(
      fc.asyncProperty(
        plaintexts,
        contexts,
        fc.integer({ min: 1, max: 64 }),
        async (plaintext, context, cut) => {
          const ad = columnAssociatedData(context);
          const sealed = unwrap(await seal(key, plaintext, ad));
          const truncated = sealed.slice(0, Math.max(0, sealed.byteLength - cut));
          const extended = new Uint8Array(sealed.byteLength + cut);
          extended.set(sealed);
          expectErr(await open(key, truncated, ad), "SECURITY_DECRYPT_FAILED");
          expectErr(await open(key, extended, ad), "SECURITY_DECRYPT_FAILED");
        },
      ),
      { numRuns: 300 },
    );
  });
});
