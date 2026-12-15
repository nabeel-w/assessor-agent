import { describe, expect, test } from "bun:test";
import { BlobId } from "@aa/core";
import fc from "fast-check";
import { columnAssociatedData } from "#src/ad.ts";
import { type AeadKey, gcmEncrypt, importAeadKey, open, seal } from "#src/aead.ts";
import { aeadKeyLabel, deriveAeadKey, hkdfAeadKey, importRootKey, type RootKey } from "#src/kdf.ts";
import { KEY_BYTES, subtle } from "#src/key-material.ts";
import { randomBytes } from "#src/random.ts";
import { expectErr, hex, unwrap, utf8 } from "./support/bytes.ts";

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => (from + i).toString(16).padStart(2, "0")).join(
    "",
  );

/** RFC 5869, appendix A, test cases 1 to 3 (HKDF-SHA256). */
const RFC5869 = [
  {
    name: "test case 1",
    ikm: "0b".repeat(22),
    salt: range(0x00, 0x0c),
    info: range(0xf0, 0xf9),
    okm: "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865",
  },
  {
    name: "test case 2 (long inputs)",
    ikm: range(0x00, 0x4f),
    salt: range(0x60, 0xaf),
    info: range(0xb0, 0xff),
    okm:
      "b11e398dc80327a1c8e7f78c596a49344f012eda2d4efad8a050cc4c19afa97c59045a99cac7827271cb" +
      "41c65e590e09da3275600c2f09b8367793a9aca3db71cc30c58179ec3e87c14c01d5c1f3434f1d87",
  },
  {
    name: "test case 3 (empty salt and info)",
    ikm: "0b".repeat(22),
    salt: "",
    info: "",
    okm: "8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8",
  },
];

/** Two keys are the same key if they encrypt a block identically under one nonce. */
async function sameKey(a: AeadKey, b: AeadKey): Promise<boolean> {
  const nonce = new Uint8Array(12);
  const block = utf8("known-answer probe block 0123456");
  const [x, y] = await Promise.all([
    gcmEncrypt(a, nonce, block, block),
    gcmEncrypt(b, nonce, block, block),
  ]);
  return Buffer.from(x).equals(Buffer.from(y));
}

const randomRoot = async () => unwrap(await importRootKey(randomBytes(KEY_BYTES)));
const ad = columnAssociatedData({
  table: "decision",
  column: "rationale",
  rowId: "1",
  schemaVersion: 1,
});

describe("HKDF-SHA256 known answers", () => {
  test.each(RFC5869)("$name: the derived key is the first 32 bytes of OKM", async (v) => {
    // HKDF output has the prefix property: a 32-byte output is the start of any longer one.
    // importRootKey takes only 32 bytes (DK's size); the RFC's 22- and 80-byte inputs are
    // imported directly, so this tests the derivation itself.
    const root = (await subtle.importKey("raw", hex(v.ikm), "HKDF", false, [
      "deriveKey",
    ])) as RootKey;
    const derived = unwrap(await hkdfAeadKey(root, hex(v.salt), hex(v.info)));
    const expected = unwrap(await importAeadKey(hex(v.okm.slice(0, KEY_BYTES * 2))));
    expect(await sameKey(derived, expected)).toBe(true);
  });
});

describe("deriveAeadKey", () => {
  test("is deterministic: the same root and label give the same key", async () => {
    const bytes = randomBytes(KEY_BYTES);
    const [a, b] = await Promise.all([importRootKey(bytes), importRootKey(bytes.slice())]);
    const label = aeadKeyLabel.row("chunk");
    const sealed = unwrap(await seal(unwrap(await deriveAeadKey(unwrap(a), label)), utf8("x"), ad));
    expect(unwrap(await open(unwrap(await deriveAeadKey(unwrap(b), label)), sealed, ad))).toEqual(
      utf8("x"),
    );
  });

  test("different labels give independent keys", async () => {
    const root = await randomRoot();
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.stringMatching(/^[a-z][a-z0-9_]{0,15}$/), { minLength: 2, maxLength: 2 }),
        async ([first = "", second = ""]) => {
          const a = unwrap(await deriveAeadKey(root, aeadKeyLabel.row(first)));
          const b = unwrap(await deriveAeadKey(root, aeadKeyLabel.row(second)));
          expect(await sameKey(a, b)).toBe(false);
          expectErr(
            await open(b, unwrap(await seal(a, utf8("x"), ad)), ad),
            "SECURITY_DECRYPT_FAILED",
          );
        },
      ),
      { numRuns: 50 },
    );
  });

  test("different roots give different keys for the same label", async () => {
    const label = aeadKeyLabel.vectors;
    const a = unwrap(await deriveAeadKey(await randomRoot(), label));
    const b = unwrap(await deriveAeadKey(await randomRoot(), label));
    expect(await sameKey(a, b)).toBe(false);
  });

  test("labels follow the spec's key hierarchy", () => {
    const blobId = "019b2c4e-8a10-7c3d-9e2f-0123456789ab" as BlobId;
    expect(String(aeadKeyLabel.row("evidence_file"))).toBe("row/evidence_file");
    expect(String(aeadKeyLabel.file(blobId))).toBe(`file/${blobId}`);
    expect(String(aeadKeyLabel.vectors)).toBe("index/vectors");
  });

  test("a table name that is not an identifier is a programmer error", () => {
    for (const table of ["", "Chunk", "row/x", "a|b", "1table", "a b"]) {
      expect(() => aeadKeyLabel.row(table)).toThrow(TypeError);
    }
  });

  test("a blob id that is not a lowercase UUIDv7 is a programmer error, even when cast", () => {
    for (const blobId of [
      "",
      "019B2C4E-8A10-7C3D-9E2F-0123456789AB",
      "019b2c4e-8a10-4c3d-9e2f-0123456789ab",
      "019b2c4e-8a10-7c3d-9e2f-0123456789ab/x",
      "../row/chunk",
    ]) {
      expect(() => aeadKeyLabel.file(blobId as BlobId)).toThrow(TypeError);
    }
    expect(String(aeadKeyLabel.file(BlobId.generate()))).toMatch(/^file\/[0-9a-f-]{36}$/);
  });

  test("root keys must be 32 bytes", async () => {
    expectErr(await importRootKey(new Uint8Array(16)), "INTERNAL_UNEXPECTED");
  });
});
