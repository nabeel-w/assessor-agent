import { BlobId, ok, type Result } from "@aa/core";
import { TAG_BYTES } from "#src/aead.ts";
import { deriveFileKey, type FileKey } from "#src/file-key.ts";
import {
  decryptFile,
  encryptFile,
  FILE_CHUNK_BYTES,
  type FileStream,
  STREAM_HEADER_BYTES,
} from "#src/stream.ts";
import { unwrap } from "./bytes.ts";
import { randomRoot } from "./keys.ts";

export const SEALED_CHUNK_BYTES = FILE_CHUNK_BYTES + TAG_BYTES;

/** A file key for a fresh blob under a fresh engagement root. */
export async function randomFileKey(): Promise<FileKey> {
  return unwrap(await deriveFileKey(await randomRoot(), BlobId.generate()));
}

/** Deterministic bytes, so a failing property reproduces from its seed. */
export function patternBytes(length: number, seed = 1): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  let state = seed >>> 0 || 1;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    bytes[i] = state >>> 24;
  }
  return bytes;
}

/** Yields `bytes` in pieces of `size`, as a file stream would. */
export async function* piecesOf(bytes: Uint8Array, size: number): AsyncGenerator<Uint8Array> {
  for (let offset = 0; offset < bytes.byteLength; offset += size) {
    yield bytes.subarray(offset, offset + size);
  }
}

export function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/** The whole output of a file stream, or its first error. */
export async function collect(stream: FileStream): Promise<Result<Uint8Array<ArrayBuffer>>> {
  const parts: Uint8Array[] = [];
  for await (const piece of stream) {
    if (!piece.ok) return piece;
    parts.push(piece.value);
  }
  return ok(concat(parts));
}

export async function encryptBytes(
  key: FileKey,
  plaintext: Uint8Array,
  pieceBytes = 4096,
): Promise<Uint8Array<ArrayBuffer>> {
  return unwrap(await collect(encryptFile(key, piecesOf(plaintext, pieceBytes))));
}

export function decryptBytes(
  key: FileKey,
  ciphertext: Uint8Array,
  pieceBytes = 4096,
): Promise<Result<Uint8Array<ArrayBuffer>>> {
  return collect(decryptFile(key, piecesOf(ciphertext, pieceBytes)));
}

/** Splits an encrypted file into its header and its sealed chunks. */
export function splitFile(file: Uint8Array<ArrayBuffer>): {
  header: Uint8Array<ArrayBuffer>;
  chunks: Uint8Array<ArrayBuffer>[];
} {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  for (let offset = STREAM_HEADER_BYTES; offset < file.byteLength; offset += SEALED_CHUNK_BYTES) {
    chunks.push(file.slice(offset, offset + SEALED_CHUNK_BYTES));
  }
  return { header: file.slice(0, STREAM_HEADER_BYTES), chunks };
}
