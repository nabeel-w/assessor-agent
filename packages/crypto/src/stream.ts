import { aaError, err, fromPromise, ok, type Result } from "@aa/core";
import {
  DECRYPT_FAILED,
  ENCRYPT_FAILED,
  gcmDecrypt,
  gcmEncrypt,
  NONCE_BYTES,
  TAG_BYTES,
} from "#src/aead.ts";
import { ByteReader, SourceError } from "#src/byte-reader.ts";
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
 * error, so product code reads files with `decryptFileTo`, which reports success only after the
 * final chunk verified; `decryptFile` stays internal to this package.
 */

/** Plaintext bytes in every chunk but the last. */
export const FILE_CHUNK_BYTES = 64 * 1024;
export const STREAM_VERSION = 1;
const PREFIX_BYTES = 7;
export const STREAM_HEADER_BYTES = 1 + PREFIX_BYTES;
const SEALED_CHUNK_BYTES = FILE_CHUNK_BYTES + TAG_BYTES;
/** The chunk counter is 32 bits: 2^32 chunks of 64 KiB, 256 TiB, far above any evidence file. */
export const MAX_CHUNKS = 2 ** 32;

const READ_FAILED = aaError("INTERNAL_IO", "Reading the file stream failed");
const STREAM_BROKEN = aaError("INTERNAL_UNEXPECTED", "The file stream failed unexpectedly");
const SINK_FAILED = "Writing the decrypted file failed";
const TOO_LARGE = aaError("SECURITY_LIMIT_EXCEEDED", "File is too large to encrypt");

/** One piece of output; the stream ends after the first error. */
export type FileStream = AsyncGenerator<Result<Uint8Array<ArrayBuffer>>, void, undefined>;

/**
 * Receives a file's plaintext one verified chunk at a time. The chunk is zeroised when the sink
 * returns, so copy what must be kept, and do not commit, index or show what the sink received
 * unless the read returned ok: only then is the file known to be complete.
 */
export type PlaintextSink = (chunk: Uint8Array<ArrayBuffer>) => void | Promise<void>;

/** Chunks a stream may hold; at most the 32-bit counter's 2^32, so a nonce never repeats. */
function chunkLimit(maxChunks: number): number {
  if (!Number.isSafeInteger(maxChunks) || maxChunks < 1 || maxChunks > MAX_CHUNKS) {
    throw new TypeError("maxChunks must be an integer from 1 to 2^32");
  }
  return maxChunks;
}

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
  maxChunks: number,
  tooMany: Result<never>,
  transform: ChunkTransform,
): FileStream {
  for (let counter = 0; counter < maxChunks; counter++) {
    const block = await reader.read(blockBytes);
    const last = await reader.atEnd();
    const output = await transform(block, chunkNonce(header, counter, last));
    yield output;
    if (!output.ok || last) return;
  }
  yield tooMany;
}

/**
 * Runs `body` over `source`, turning an error the source threw into INTERNAL_IO and any other
 * throw (a programmer error, such as a wrong key type) into INTERNAL_UNEXPECTED.
 */
async function* guarded(
  source: AsyncIterable<Uint8Array>,
  body: (reader: ByteReader) => FileStream,
): FileStream {
  const reader = new ByteReader(source);
  try {
    yield* body(reader);
  } catch (cause) {
    yield err(cause instanceof SourceError ? READ_FAILED : STREAM_BROKEN);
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

/**
 * Encrypts under a given header, with at most `maxChunks` chunks. Exported for known-answer and
 * limit tests; use `encryptFile`.
 */
export function encryptFileWithHeader(
  key: FileKey,
  source: AsyncIterable<Uint8Array>,
  header: Uint8Array<ArrayBuffer>,
  maxChunks = MAX_CHUNKS,
): FileStream {
  const limit = chunkLimit(maxChunks);
  return guarded(source, async function* (reader) {
    yield ok(header.slice());
    yield* transformChunks(
      reader,
      header,
      FILE_CHUNK_BYTES,
      limit,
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
 * plaintext pieces are the caller's to zeroise. Not exported from the package: product code uses
 * `decryptFileTo`, which cannot report a truncated stream as complete.
 */
export function decryptFile(
  key: FileKey,
  source: AsyncIterable<Uint8Array>,
  maxChunks = MAX_CHUNKS,
): FileStream {
  const limit = chunkLimit(maxChunks);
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
      limit,
      err(DECRYPT_FAILED),
      openChunk(key, header),
    );
  });
}

/**
 * Decrypts a file written by `encryptFile` into `sink`, one verified chunk at a time, zeroising
 * each chunk once the sink returns. Returns ok only after the final chunk verified, so a cut
 * stream can never be taken for a whole file: a changed, cut or foreign file is
 * SECURITY_DECRYPT_FAILED, a failing source INTERNAL_IO, and a sink that throws INTERNAL_IO with
 * its error as the cause.
 */
export async function decryptFileTo(
  key: FileKey,
  source: AsyncIterable<Uint8Array>,
  sink: PlaintextSink,
): Promise<Result<void>> {
  for await (const piece of decryptFile(key, source)) {
    if (!piece.ok) return piece;
    try {
      await sink(piece.value);
    } catch (cause) {
      return err(aaError("INTERNAL_IO", SINK_FAILED, cause));
    } finally {
      zeroise(piece.value);
    }
  }
  return ok(undefined);
}
