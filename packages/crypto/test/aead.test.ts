import { describe, expect, test } from "bun:test";
import { columnAssociatedData } from "#src/ad.ts";
import {
  gcmDecrypt,
  gcmEncrypt,
  importAeadKey,
  NONCE_BYTES,
  open,
  SEALED_VERSION,
  seal,
  TAG_BYTES,
} from "#src/aead.ts";
import { expectErr, hex, rawAd, toHex, unwrap, utf8 } from "./support/bytes.ts";
import { randomAeadKey } from "./support/keys.ts";

/**
 * AES-256-GCM known answers with 96-bit IVs and 128-bit tags: the GCM specification's test
 * cases 13 to 16 (McGrew and Viega, also used by NIST SP 800-38D validation) and two vectors from
 * NIST CAVP gcmEncryptExtIV256.rsp.
 */
const K15 = "feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308";
const P15 =
  "d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a72" +
  "1c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b391aafd255";
const C15 =
  "522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa" +
  "8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662898015ad";
const VECTORS = [
  {
    name: "GCM test case 13 (empty)",
    key: "00".repeat(32),
    iv: "00".repeat(12),
    pt: "",
    aad: "",
    ct: "",
    tag: "530f8afbc74536b9a963b4f1c4cb738b",
  },
  {
    name: "GCM test case 14",
    key: "00".repeat(32),
    iv: "00".repeat(12),
    pt: "00".repeat(16),
    aad: "",
    ct: "cea7403d4d606b6e074ec5d3baf39d18",
    tag: "d0d1c8a799996bf0265b98b5d48ab919",
  },
  {
    name: "GCM test case 15",
    key: K15,
    iv: "cafebabefacedbaddecaf888",
    pt: P15,
    aad: "",
    ct: C15,
    tag: "b094dac5d93471bdec1a502270e3cc6c",
  },
  {
    name: "GCM test case 16 (with AAD)",
    key: K15,
    iv: "cafebabefacedbaddecaf888",
    pt: P15.slice(0, 120),
    aad: "feedfacedeadbeeffeedfacedeadbeefabaddad2",
    ct: C15.slice(0, 120),
    tag: "76fc6ece0f4e1768cddf8853bb2d551b",
  },
  {
    name: "CAVP gcmEncryptExtIV256 PTlen 0 count 0",
    key: "b52c505a37d78eda5dd34f20c22540ea1b58963cf8e5bf8ffa85f9f2492505b4",
    iv: "516c33929df5a3284ff463d7",
    pt: "",
    aad: "",
    ct: "",
    tag: "bdc1ac884d332457a1d2664f168c76f0",
  },
  {
    name: "CAVP gcmEncryptExtIV256 PTlen 128 count 0",
    key: "31bdadd96698c204aa9ce1448ea94ae1fb4a9a0b3c9d773b51bb1822666b8f22",
    iv: "0d18e06c7c725ac9e362e1ce",
    pt: "2db5168e932556f8089a0622981d017d",
    aad: "",
    ct: "fa4362189661d163fcd6a56d8bf0405a",
    tag: "d636ac1bbedd5cc3ee727dc2ab4a9489",
  },
];

describe("AES-256-GCM known answers", () => {
  test.each(VECTORS)("$name", async ({ key, iv, pt, aad, ct, tag }) => {
    const aeadKey = unwrap(await importAeadKey(hex(key)));
    const encrypted = await gcmEncrypt(aeadKey, hex(iv), hex(pt), hex(aad));
    expect(toHex(encrypted)).toBe(ct + tag);
    expect(toHex(await gcmDecrypt(aeadKey, hex(iv), encrypted, hex(aad)))).toBe(pt);
  });

  test.each(VECTORS)("open reads $name as a sealed blob", async ({ key, iv, pt, aad, ct, tag }) => {
    const aeadKey = unwrap(await importAeadKey(hex(key)));
    const sealed = hex(`0${SEALED_VERSION}${iv}${ct}${tag}`);
    expect(toHex(unwrap(await open(aeadKey, sealed, rawAd(hex(aad)))))).toBe(pt);
  });
});

describe("seal and open", () => {
  const ad = columnAssociatedData({
    table: "chunk",
    column: "text",
    rowId: "019b2c4e-8a10-7c3d-9e2f-0123456789ab",
    schemaVersion: 1,
  });

  test("a sealed blob is version byte, nonce, ciphertext and tag", async () => {
    const key = await randomAeadKey();
    const plaintext = utf8("synthetic canary AA-CANARY-0001");
    const sealed = unwrap(await seal(key, plaintext, ad));
    expect(sealed.byteLength).toBe(1 + NONCE_BYTES + plaintext.byteLength + TAG_BYTES);
    expect(sealed[0]).toBe(SEALED_VERSION);
    expect(Buffer.from(sealed).includes(Buffer.from(plaintext))).toBe(false);
    expect(unwrap(await open(key, sealed, ad))).toEqual(plaintext);
  });

  test("an empty plaintext round-trips", async () => {
    const key = await randomAeadKey();
    const sealed = unwrap(await seal(key, new Uint8Array(0), ad));
    expect(unwrap(await open(key, sealed, ad)).byteLength).toBe(0);
  });

  test("blobs shorter than the header and tag, and unknown versions, fail", async () => {
    const key = await randomAeadKey();
    const sealed = unwrap(await seal(key, utf8("x"), ad));
    expectErr(await open(key, new Uint8Array(0), ad), "SECURITY_DECRYPT_FAILED");
    expectErr(
      await open(key, sealed.slice(0, 1 + NONCE_BYTES + TAG_BYTES - 1), ad),
      "SECURITY_DECRYPT_FAILED",
    );
    const otherVersion = sealed.slice();
    otherVersion[0] = SEALED_VERSION + 1;
    expectErr(await open(key, otherVersion, ad), "SECURITY_DECRYPT_FAILED");
  });

  test("another key fails with the same error", async () => {
    const sealed = unwrap(await seal(await randomAeadKey(), utf8("x"), ad));
    expectErr(await open(await randomAeadKey(), sealed, ad), "SECURITY_DECRYPT_FAILED");
  });

  test("keys must be 32 bytes", async () => {
    for (const length of [0, 16, 31, 33, 64]) {
      expectErr(await importAeadKey(new Uint8Array(length)), "INTERNAL_UNEXPECTED");
    }
  });
});
