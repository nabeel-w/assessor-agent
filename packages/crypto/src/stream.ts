import { aaError, err, fromPromise, ok, type Result } from "@aa/core";
import {
  DECRYPT_FAILED,
  ENCRYPT_FAILED,
  gcmDecrypt,
  gcmEncrypt,
  NONCE_BYTES,
  TAG_BYTES,
} from "#src/aead.ts";
import { ByteReader } from "#src/byte-reader.ts";
import type { FileKey } from "#src/file-key.ts";
import { randomBytes } from "#src/random.ts";
import { zeroise } from "#src/zeroise.ts";

/**
 * Chunked file encryption, STREAM style (Hoang, Reyhanitabar, Rogaway and Vizár, "Online
 * authenticated-encryption and its nonce-reuse misuse-resistance", CRYPTO 2015), as BUILD-SPEC,
 * Encryption formats, Files says:
 *
 *   file  = header ‖ chunk₀ ‖ chunk₁ ‖ … ‖ chunkₙ
 *   header = version (1 byte) ‖ nonce prefix (7 random bytes)
 *   chunkᵢ = AES-256-GCM(file key, nonceᵢ, plaintextᵢ, associated data = header)
 *   nonceᵢ = nonce prefix ‖ i (4 bytes, big-endian) ‖ last-chunk flag (1 byte: 1 on chunkₙ, else 0)
 *
 * Every plaintext chunk is 64 KiB except the last, which holds 0 to 64 KiB, so an empty file is
 * one empty final chunk. Moving a chunk changes its counter, dropping the final chunk leaves a
 * chunk without the flag, appending anything makes the flagged chunk non-final, and a chunk from
 * another file has another key (the file key is per blob) or another prefix: each fails its tag.
 *
 * Output is streamed: at most one chunk of plaintext and one of ciphertext are held at a time.
 * Decrypted chunks are authentic, but the file is only complete once the stream ends with no
 * error, so a caller must not act on (commit, index or show) a file before then.
 */

/** Plaintext bytes in every chunk but the last. */
export const FILE_CHUNK_BYTES = 64 * 1024;
export const STREAM_VERSION = 1;
const PREFIX_BYTES = 7;
export const STREAM_HEADER_BYTES = 1 + PREFIX_BYTES;
const SEALED_CHUNK_BYTES = FILE_CHUNK_BYTES + TAG_BYTES;
/** The chunk counter is 32 bits: 2^32 chunks of 64 KiB, 256 TiB, far above any evidence file. */
const MAX_CHUNKS = 2 ** 32;

const READ_FAILED = aaError("INTERNAL_IO", "Reading the file stream failed");
const TOO_LARGE = aaError("SECURITY_LIMIT_EXCEEDED", "File is too large to encrypt");

/** One piece of output; the stream ends after the first error. */
export type FileStream = AsyncGenerator<Result<Uint8Array<ArrayBuffer>>, void, undefined>;

/** nonceᵢ for chunk `counter` of the file with `header`. */
export function chunkNonce(
  header: Uint8Array<ArrayBuffer>,
  counter: number,
  last: boolean,
): Uint8Array<ArrayBuffer> {
  const nonce = new Uint8Array(NONCE_BYTES);
  nonce.set(header.subarray(1, STREAM_HEADER_BYTES));
  new DataView(nonce.buffer).setUint32(PREFIX_BYTES, counter);
  nonce[NONCE_BYTES - 1] = last ? 1 : 0;
  return nonce;
}

type ChunkTransform = (
  block: Uint8Array<ArrayBuffer>,
  nonce: Uint8Array<ArrayBuffer>,
) => Promise<Result<Uint8Array<ArrayBuffer>>>;

/**
 * Reads `blockBytes` at a time and yields each block transformed under its nonce. A block is the
 * last one exactly when the source ends after it. Stops after the first error, and releases the
 * source however the stream ends.
 */
async function* transformChunks(
  reader: ByteReader,
  header: Uint8Array<ArrayBuffer>,
  blockBytes: number,
  tooMany: Result<never>,
  transform: ChunkTransform,
): FileStream {
  for (let counter = 0; counter < MAX_CHUNKS; counter++) {
    const block = await reader.read(blockBytes);
    const last = await reader.atEnd();
    const output = await transform(block, chunkNonce(header, counter, last));
    yield output;
    if (!output.ok || last) return;
  }
  yield tooMany;
}

/** Runs `body` over `source`, turning a source error into INTERNAL_IO. */
async function* guarded(
  source: AsyncIterable<Uint8Array>,
  body: (reader: ByteReader) => FileStream,
): FileStream {
  const reader = new ByteReader(source);
  try {
    yield* body(reader);
  } catch {
    yield err(READ_FAILED);
  } finally {
    await reader.close();
  }
}

/** Seals one plaintext chunk, then zeroises it. */
const sealChunk =
  (key: FileKey, header: Uint8Array<ArrayBuffer>): ChunkTransform =>
  async (block, nonce) => {
    const sealed = await fromPromise(gcmEncrypt(key, nonce, block, header), () => ENCRYPT_FAILED);
    zeroise(block);
    return sealed;
  };

/** Encrypts under a given header. Exported for known-answer tests; use `encryptFile`. */
export function encryptFileWithHeader(
  key: FileKey,
  source: AsyncIterable<Uint8Array>,
  header: Uint8Array<ArrayBuffer>,
): FileStream {
  return guarded(source, async function* (reader) {
    yield ok(header.slice());
    yield* transformChunks(
      reader,
      header,
      FILE_CHUNK_BYTES,
      err(TOO_LARGE),
      sealChunk(key, header),
    );
  });
}

/**
 * Encrypts the bytes of `source` (any async iterable of byte pieces, a `ReadableStream`
 * included) under a fresh random nonce prefix. Yields the header, then one sealed chunk at a
 * time; write each piece in order. The source is read lazily and released when the stream ends.
 */
export function encryptFile(key: FileKey, source: AsyncIterable<Uint8Array>): FileStream {
  const header = new Uint8Array(STREAM_HEADER_BYTES);
  header[0] = STREAM_VERSION;
  header.set(randomBytes(PREFIX_BYTES), 1);
  return encryptFileWithHeader(key, source, header);
}

const openChunk =
  (key: FileKey, header: Uint8Array<ArrayBuffer>): ChunkTransform =>
  async (block, nonce) =>
    block.byteLength < TAG_BYTES
      ? err(DECRYPT_FAILED)
      : fromPromise(gcmDecrypt(key, nonce, block, header), () => DECRYPT_FAILED);

/**
 * Decrypts a file written by `encryptFile`, yielding its plaintext one chunk at a time. A wrong
 * key, a changed byte, a missing, extra, moved or foreign chunk, or a short or unknown header all
 * end the stream with SECURITY_DECRYPT_FAILED; a failing source ends it with INTERNAL_IO. The
 * plaintext pieces are the caller's to zeroise.
 */
export function decryptFile(key: FileKey, source: AsyncIterable<Uint8Array>): FileStream {
  return guarded(source, async function* (reader) {
    const header = await reader.read(STREAM_HEADER_BYTES);
    if (header.byteLength !== STREAM_HEADER_BYTES || header[0] !== STREAM_VERSION) {
      yield err(DECRYPT_FAILED);
      return;
    }
    yield* transformChunks(
      reader,
      header,
      SEALED_CHUNK_BYTES,
      err(DECRYPT_FAILED),
      openChunk(key, header),
    );
  });
}
