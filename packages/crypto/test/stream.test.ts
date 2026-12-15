import { describe, expect, test } from "bun:test";
import { BlobId } from "@aa/core";
import { gcmDecrypt, TAG_BYTES } from "#src/aead.ts";
import { deriveFileKey } from "#src/file-key.ts";
import { importRootKey } from "#src/kdf.ts";
import {
  chunkNonce,
  decryptFile,
  encryptFile,
  encryptFileWithHeader,
  FILE_CHUNK_BYTES,
  STREAM_HEADER_BYTES,
  STREAM_VERSION,
} from "#src/stream.ts";
import { expectErr, hex, toHex, unwrap } from "./support/bytes.ts";
import {
  collect,
  concat,
  decryptBytes,
  encryptBytes,
  patternBytes,
  piecesOf,
  randomFileKey,
  SEALED_CHUNK_BYTES,
  splitFile,
} from "./support/stream.ts";

const C = FILE_CHUNK_BYTES;
const key = await randomFileKey();
const DECRYPT_FAILED = "SECURITY_DECRYPT_FAILED";

/**
 * Known answers computed independently with Python's `cryptography` (HKDF-SHA256 and AESGCM):
 * DK = 00..1f, blob 019b2c4e-8a10-7c3d-9e2f-0123456789ab, header 01 a0..a6, and plaintext byte i
 * = (7i + 3) mod 256.
 */
describe("STREAM known answers", async () => {
  const root = unwrap(await importRootKey(Uint8Array.from({ length: 32 }, (_, i) => i)));
  const goldenKey = unwrap(
    await deriveFileKey(root, BlobId.parse("019b2c4e-8a10-7c3d-9e2f-0123456789ab")),
  );
  const header = hex("01a0a1a2a3a4a5a6");
  const encrypt = (plaintext: Uint8Array) =>
    collect(encryptFileWithHeader(goldenKey, piecesOf(plaintext, 1000), header));

  test("an empty file is the header and one empty final chunk", async () => {
    expect(toHex(unwrap(await encrypt(new Uint8Array(0))))).toBe(
      "01a0a1a2a3a4a5a625cc39a9af6060e0cb53ae0df99519cf",
    );
  });

  test("a file of 64 KiB + 100 bytes is two chunks with the spec's nonces", async () => {
    const plaintext = Uint8Array.from({ length: C + 100 }, (_, i) => (i * 7 + 3) % 256);
    const file = unwrap(await encrypt(plaintext));
    expect(file.byteLength).toBe(65_676);
    const digest = new Bun.CryptoHasher("sha256").update(file).digest("hex");
    expect(digest).toBe("5e2975a7a2693fc9eab8219b47f5a7b4853e20a49e911334163db74629fe7bde");
    expect(toHex(file.subarray(8 + C, 8 + C + TAG_BYTES))).toBe("d429deea9b778b107084a5e43b391444");
    expect(toHex(file.subarray(-TAG_BYTES))).toBe("3c6b4a095b377b7bbd70c8b097d14f1a");
    expect(unwrap(await collect(decryptFile(goldenKey, piecesOf(file, 333))))).toEqual(plaintext);
  });
});

describe("encryptFile and decryptFile", () => {
  test.each([0, 1, 100, C - 1, C, C + 1, 2 * C, 3 * C + 17])(
    "round-trips %i bytes",
    async (length) => {
      const plaintext = patternBytes(length, length);
      const file = await encryptBytes(key, plaintext, 5000);
      const chunks = Math.max(1, Math.ceil(length / C));
      expect(file.byteLength).toBe(STREAM_HEADER_BYTES + length + chunks * TAG_BYTES);
      expect(unwrap(await decryptBytes(key, file, 7919))).toEqual(plaintext);
    },
  );

  test("the header is the version and a random 7-byte prefix; each chunk has its own nonce", async () => {
    const plaintext = patternBytes(2 * C + 5);
    const a = splitFile(await encryptBytes(key, plaintext));
    const b = splitFile(await encryptBytes(key, plaintext));
    expect(a.header[0]).toBe(STREAM_VERSION);
    expect(a.header).not.toEqual(b.header);
    expect(a.chunks).toHaveLength(3);
    for (const [i, chunk] of a.chunks.entries()) {
      // Built here byte by byte, independent of chunkNonce: prefix ‖ BE32(i) ‖ last flag.
      const nonce = concat([a.header.subarray(1), hex(`0000000${i}`), hex(i === 2 ? "01" : "00")]);
      const opened = await gcmDecrypt(key, nonce, chunk, a.header);
      expect(opened).toEqual(plaintext.subarray(i * C, (i + 1) * C));
    }
  });

  test("chunkNonce writes the counter big-endian", () => {
    const header = hex("0100112233445566");
    expect(toHex(chunkNonce(header, 0x01020304, false))).toBe("001122334455660102030400");
    expect(toHex(chunkNonce(header, 0xffffffff, true))).toBe("00112233445566ffffffff01");
  });

  test("reads a ReadableStream source and accepts pieces of any size", async () => {
    const plaintext = patternBytes(C + 3);
    const file = unwrap(await collect(encryptFile(key, new Blob([plaintext]).stream())));
    expect(unwrap(await collect(decryptFile(key, new Blob([file]).stream())))).toEqual(plaintext);
    expect(unwrap(await decryptBytes(key, file, 1))).toEqual(plaintext);
  });
});

describe("tampering fails to decrypt", async () => {
  const plaintext = patternBytes(3 * C + 10);
  const file = await encryptBytes(key, plaintext);
  const { header, chunks } = splitFile(file);
  const [c0, c1, c2, c3] = chunks as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
  const failsToDecrypt = async (bytes: Uint8Array) =>
    expectErr(await decryptBytes(key, bytes), DECRYPT_FAILED);

  test("truncation: dropping the final chunk, or cutting at any chunk boundary", async () => {
    await failsToDecrypt(concat([header, c0, c1, c2]));
    for (let end = 0; end < file.byteLength; end += SEALED_CHUNK_BYTES) {
      await failsToDecrypt(file.subarray(0, end));
      await failsToDecrypt(file.subarray(0, end + STREAM_HEADER_BYTES));
    }
    await failsToDecrypt(file.subarray(0, file.byteLength - 1));
  });

  test("extension: appending a chunk, a copy of the final chunk, or any byte", async () => {
    await failsToDecrypt(concat([file, c3]));
    await failsToDecrypt(concat([file, new Uint8Array(1)]));
    await failsToDecrypt(concat([file, c0]));
  });

  test("reordering or duplicating chunks", async () => {
    await failsToDecrypt(concat([header, c1, c0, c2, c3]));
    await failsToDecrypt(concat([header, c0, c2, c1, c3]));
    await failsToDecrypt(concat([header, c0, c0, c2, c3]));
    await failsToDecrypt(concat([header, c0, c2, c3]));
  });

  test("swapping a chunk with another file's, under the same key or another blob's key", async () => {
    const other = splitFile(await encryptBytes(key, plaintext));
    await failsToDecrypt(concat([header, c0, other.chunks[1] as Uint8Array, c2, c3]));
    await failsToDecrypt(concat([other.header, c0, c1, c2, c3]));
    const foreign = splitFile(await encryptBytes(await randomFileKey(), plaintext));
    await failsToDecrypt(concat([header, c0, c1, foreign.chunks[2] as Uint8Array, c3]));
  });

  test("a wrong key, an unknown version or a missing header", async () => {
    expectErr(await decryptBytes(await randomFileKey(), file), DECRYPT_FAILED);
    await failsToDecrypt(concat([hex("02"), file.subarray(1)]));
    await failsToDecrypt(new Uint8Array(0));
    await failsToDecrypt(header);
    await failsToDecrypt(concat([header, c0.subarray(0, TAG_BYTES - 1)]));
  });
});

describe("streaming and errors", () => {
  test("reads the source lazily: never more than two chunks ahead of the output", async () => {
    let pulled = 0;
    async function* counted() {
      for await (const piece of piecesOf(patternBytes(10 * C), 1024)) {
        pulled += piece.byteLength;
        yield piece;
      }
    }
    let emitted = 0;
    for await (const piece of encryptFile(key, counted())) {
      emitted += unwrap(piece).byteLength;
      expect(pulled - emitted).toBeLessThanOrEqual(2 * C);
    }
    expect(pulled).toBe(10 * C);
  });

  test("stopping early releases the source", async () => {
    let released = false;
    async function* endless() {
      try {
        for (;;) yield patternBytes(C);
      } finally {
        released = true;
      }
    }
    let pieces = 0;
    for await (const piece of encryptFile(key, endless())) {
      unwrap(piece);
      if (++pieces === 2) break;
    }
    expect(released).toBe(true);
  });

  test("a failing source ends the stream with INTERNAL_IO", async () => {
    async function* failing() {
      yield patternBytes(C + 1);
      throw new Error("disk gone");
    }
    expectErr(await collect(encryptFile(key, failing())), "INTERNAL_IO");
    const file = await encryptBytes(key, patternBytes(2 * C));
    async function* failingCipher() {
      yield file.subarray(0, C);
      throw new Error("disk gone");
    }
    expectErr(await collect(decryptFile(key, failingCipher())), "INTERNAL_IO");
  });
});
