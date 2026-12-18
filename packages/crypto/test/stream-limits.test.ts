import { describe, expect, test } from "bun:test";
import {
  decryptFile,
  decryptFileTo,
  encryptFileWithHeader,
  FILE_CHUNK_BYTES,
  MAX_CHUNKS,
  STREAM_HEADER_BYTES,
  STREAM_VERSION,
} from "#src/stream.ts";
import { expectErr, unwrap } from "./support/bytes.ts";
import {
  collect,
  encryptBytes,
  patternBytes,
  piecesOf,
  randomFileKey,
} from "./support/stream.ts";

const C = FILE_CHUNK_BYTES;
const key = await randomFileKey();

function fixedHeader(): Uint8Array<ArrayBuffer> {
  const header = new Uint8Array(STREAM_HEADER_BYTES);
  header[0] = STREAM_VERSION;
  return header;
}

describe("the chunk-count limit", () => {
  test("encrypting one chunk more than the limit is SECURITY_LIMIT_EXCEEDED", async () => {
    const atLimit = encryptFileWithHeader(key, piecesOf(patternBytes(C + 1), C), fixedHeader(), 2);
    expect(unwrap(await collect(atLimit)).byteLength).toBeGreaterThan(C);
    const over = encryptFileWithHeader(key, piecesOf(patternBytes(2 * C + 1), C), fixedHeader(), 2);
    expectErr(await collect(over), "SECURITY_LIMIT_EXCEEDED");
  });

  test("decrypting more chunks than the limit fails before the last one", async () => {
    const file = await encryptBytes(key, patternBytes(2 * C + 1));
    expect(unwrap(await collect(decryptFile(key, piecesOf(file, 4096), 3))).byteLength).toBe(
      2 * C + 1,
    );
    expectErr(await collect(decryptFile(key, piecesOf(file, 4096), 2)), "SECURITY_DECRYPT_FAILED");
  });

  test("a limit above the 32-bit counter, or below one, is a programmer error", () => {
    const source = piecesOf(patternBytes(1), 1);
    expect(() => encryptFileWithHeader(key, source, fixedHeader(), MAX_CHUNKS + 1)).toThrow(
      TypeError,
    );
    expect(() => decryptFile(key, source, 0)).toThrow(TypeError);
  });
});

describe("errors that are not the source's", () => {
  test("a piece of the wrong type is INTERNAL_UNEXPECTED, not INTERNAL_IO", async () => {
    const broken = {
      byteLength: 4,
      subarray: () => {
        throw new TypeError("not bytes");
      },
    } as unknown as Uint8Array;
    async function* wrongType() {
      yield broken;
    }
    expectErr(await collect(decryptFile(key, wrongType())), "INTERNAL_UNEXPECTED");
  });
});

describe("decryptFileTo", () => {
  test("hands every verified chunk to the sink and zeroises it afterwards", async () => {
    const plaintext = patternBytes(2 * C + 5);
    const file = await encryptBytes(key, plaintext);
    const copies: Uint8Array[] = [];
    const seen: Uint8Array[] = [];
    unwrap(
      await decryptFileTo(key, piecesOf(file, 4096), (chunk) => {
        seen.push(chunk);
        copies.push(chunk.slice());
      }),
    );
    expect(Buffer.concat(copies)).toEqual(Buffer.from(plaintext));
    for (const chunk of seen) expect(chunk.every((byte) => byte === 0)).toBe(true);
  });

  test("a stream cut after a whole chunk is never reported complete", async () => {
    const file = await encryptBytes(key, patternBytes(2 * C + 5));
    const cut = file.subarray(0, STREAM_HEADER_BYTES + C + 16);
    let received = 0;
    const result = await decryptFileTo(key, piecesOf(cut, 4096), (chunk) => {
      received += chunk.byteLength;
    });
    expectErr(result, "SECURITY_DECRYPT_FAILED");
    expect(received).toBeLessThanOrEqual(C);
  });

  test("a sink that throws is INTERNAL_IO and stops the read", async () => {
    const file = await encryptBytes(key, patternBytes(3 * C));
    let calls = 0;
    const result = await decryptFileTo(key, piecesOf(file, 4096), () => {
      calls++;
      throw new Error("disk full");
    });
    expectErr(result, "INTERNAL_IO");
    expect(calls).toBe(1);
  });
});
