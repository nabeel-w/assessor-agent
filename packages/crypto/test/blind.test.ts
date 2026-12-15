import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { base32 } from "#src/base32.ts";
import { BLINDED_TOKEN_CHARS, blindToken, deriveIndexKey, type IndexKey } from "#src/blind.ts";
import { importRootKey } from "#src/kdf.ts";
import { KEY_BYTES, subtle } from "#src/key-material.ts";
import { randomBytes } from "#src/random.ts";
import { expectErr, unwrap, utf8 } from "./support/bytes.ts";
import { randomRoot } from "./support/keys.ts";

const indexKeyOf = async (bytes: Uint8Array<ArrayBuffer>) =>
  unwrap(await deriveIndexKey(unwrap(await importRootKey(bytes))));
const blind = async (key: IndexKey, token: string) => unwrap(await blindToken(key, token));
const tokens = fc.string({ minLength: 1, maxLength: 40 }).filter((t) => t.trim().length > 0);

describe("base32", () => {
  test("matches RFC 4648, section 10, in lowercase without padding", () => {
    const vectors = ["", "my", "mzxq", "mzxw6", "mzxw6yq", "mzxw6ytb", "mzxw6ytboi"];
    for (const [n, expected] of vectors.entries()) {
      expect(base32(utf8("foobar".slice(0, n)))).toBe(expected);
    }
  });
});

/** Known answers computed independently with Python's `hmac` and `cryptography` (HKDF). */
describe("blindToken known answers", () => {
  test("is the first 13 base32 characters of HMAC-SHA256 (RFC 4231, test case 2)", async () => {
    const jefe = (await subtle.importKey(
      "raw",
      utf8("Jefe"),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    )) as IndexKey;
    // HMAC = 5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843.
    expect(String(await blind(jefe, "what do ya want for nothing?"))).toBe("lpomcrv7mb2u4");
  });

  test("uses HKDF(DK, index/tokens) and the normalised token", async () => {
    const key = await indexKeyOf(Uint8Array.from({ length: KEY_BYTES }, (_, i) => i));
    expect(String(await blind(key, "ISM-1234"))).toBe("7bqawoade6ti5");
    expect(String(await blind(key, "Essential Eight"))).toBe("vz5ba6ebldtwk");
    expect(String(await blind(key, "CAFÉ"))).toBe("azgh7p5l4ec4e");
  });
});

describe("blindToken", () => {
  test("is stable per key: the same engagement key always gives the same token", async () => {
    const bytes = randomBytes(KEY_BYTES);
    const [a, b] = [await indexKeyOf(bytes), await indexKeyOf(bytes.slice())];
    await fc.assert(
      fc.asyncProperty(tokens, async (token) => {
        const blinded = await blind(a, token);
        expect(blinded).toHaveLength(BLINDED_TOKEN_CHARS);
        expect(blinded).toMatch(/^[a-z2-7]{13}$/);
        expect(await blind(a, token)).toBe(blinded);
        expect(await blind(b, token)).toBe(blinded);
      }),
      { numRuns: 200 },
    );
  });

  test("is different across engagements for the same token", async () => {
    await fc.assert(
      fc.asyncProperty(tokens, async (token) => {
        const a = unwrap(await deriveIndexKey(await randomRoot()));
        const b = unwrap(await deriveIndexKey(await randomRoot()));
        expect(await blind(a, token)).not.toBe(await blind(b, token));
      }),
      { numRuns: 200 },
    );
  });

  test("normalises first: case, width and composition variants blind alike", async () => {
    const key = unwrap(await deriveIndexKey(await randomRoot()));
    const same = async (...variants: string[]) => {
      const blinded = await Promise.all(variants.map((v) => blind(key, v)));
      expect(new Set(blinded).size).toBe(1);
    };
    await same("ISM-1234", "ism-1234", "ＩＳＭ-１２３４");
    await same("café", "café", "CAFÉ");
    await same("ﬁle", "file", "FILE");
    expect(await blind(key, "ism-1234")).not.toBe(await blind(key, "ism-1235"));
  });

  test("an empty token is refused", async () => {
    const key = unwrap(await deriveIndexKey(await randomRoot()));
    expectErr(await blindToken(key, ""), "USER_INVALID_ARGUMENT");
  });
});
