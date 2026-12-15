import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import {
  generateSigningKeyPair,
  importSigningKey,
  importVerifyKey,
  SIGNATURE_BYTES,
  sign,
  verify,
} from "#src/sign.ts";
import { expectErr, flipBit, hex, toHex, unwrap, utf8 } from "./support/bytes.ts";

/** RFC 8032, section 7.1, tests 1 to 3 (Ed25519). */
const RFC8032 = [
  {
    name: "test 1 (empty message)",
    seed: "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
    publicKey: "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
    message: "",
    signature:
      "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155" +
      "5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
  },
  {
    name: "test 2 (one byte)",
    seed: "4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb",
    publicKey: "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c",
    message: "72",
    signature:
      "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da" +
      "085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00",
  },
  {
    name: "test 3 (two bytes)",
    seed: "c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7",
    publicKey: "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025",
    message: "af82",
    signature:
      "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac" +
      "18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a",
  },
];

describe("Ed25519 known answers", () => {
  test.each(RFC8032)("$name", async (v) => {
    const signingKey = unwrap(await importSigningKey(hex(v.seed)));
    const signature = unwrap(await sign(signingKey, hex(v.message)));
    expect(toHex(signature)).toBe(v.signature);
    const verifyKey = unwrap(await importVerifyKey(hex(v.publicKey)));
    expect(await verify(verifyKey, hex(v.message), signature)).toEqual({
      ok: true,
      value: undefined,
    });
  });
});

describe("Ed25519 keys, signing and verifying", () => {
  test("a generated pair signs with its seed and verifies with its public key", async () => {
    const { seed, publicKey } = unwrap(await generateSigningKeyPair());
    expect(seed.byteLength).toBe(32);
    expect(publicKey.byteLength).toBe(32);
    const signature = unwrap(await sign(unwrap(await importSigningKey(seed)), utf8("chain head")));
    expect(signature.byteLength).toBe(SIGNATURE_BYTES);
    expect(
      (await verify(unwrap(await importVerifyKey(publicKey)), utf8("chain head"), signature)).ok,
    ).toBe(true);
  });

  test("two generated pairs differ", async () => {
    const [a, b] = await Promise.all([generateSigningKeyPair(), generateSigningKeyPair()]);
    expect(toHex(unwrap(a).seed)).not.toBe(toHex(unwrap(b).seed));
  });

  test("flipping any bit of the message or the signature fails verification", async () => {
    const { seed, publicKey } = unwrap(await generateSigningKeyPair());
    const signingKey = unwrap(await importSigningKey(seed));
    const verifyKey = unwrap(await importVerifyKey(publicKey));
    await fc.assert(
      fc.asyncProperty(
        fc.uint8Array({ minLength: 1, maxLength: 512 }).map((b) => new Uint8Array(b)),
        fc.nat(),
        async (message, n) => {
          const signature = unwrap(await sign(signingKey, message));
          const badMessage = flipBit(message, n % (message.byteLength * 8));
          const badSignature = flipBit(signature, n % (SIGNATURE_BYTES * 8));
          expectErr(await verify(verifyKey, badMessage, signature), "SECURITY_TAMPER_DETECTED");
          expectErr(await verify(verifyKey, message, badSignature), "SECURITY_TAMPER_DETECTED");
        },
      ),
      { numRuns: 300 },
    );
  });

  test("another key's public key does not verify", async () => {
    const [a, b] = [unwrap(await generateSigningKeyPair()), unwrap(await generateSigningKeyPair())];
    const signature = unwrap(await sign(unwrap(await importSigningKey(a.seed)), utf8("m")));
    expectErr(
      await verify(unwrap(await importVerifyKey(b.publicKey)), utf8("m"), signature),
      "SECURITY_TAMPER_DETECTED",
    );
  });

  test("malformed lengths are refused", async () => {
    const { publicKey } = unwrap(await generateSigningKeyPair());
    const verifyKey = unwrap(await importVerifyKey(publicKey));
    expectErr(await importSigningKey(new Uint8Array(31)), "INTERNAL_UNEXPECTED");
    expectErr(await importVerifyKey(new Uint8Array(33)), "SECURITY_TAMPER_DETECTED");
    expectErr(await verify(verifyKey, utf8("m"), new Uint8Array(63)), "SECURITY_TAMPER_DETECTED");
  });
});
