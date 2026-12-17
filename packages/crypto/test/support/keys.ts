import { type AeadKey, gcmEncrypt, importAeadKey } from "#src/aead.ts";
import type { FileKey } from "#src/file-key.ts";
import { importRootKey, type RootKey } from "#src/kdf.ts";
import { KEY_BYTES } from "#src/key-material.ts";
import { randomBytes } from "#src/random.ts";
import { unwrap, utf8 } from "./bytes.ts";

export async function randomAeadKey(): Promise<AeadKey> {
  return unwrap(await importAeadKey(randomBytes(KEY_BYTES)));
}

export async function randomRoot(): Promise<RootKey> {
  return unwrap(await importRootKey(randomBytes(KEY_BYTES)));
}

/** Two keys are the same key if they encrypt a block identically under one nonce. */
export async function sameKey(a: AeadKey | FileKey, b: AeadKey | FileKey): Promise<boolean> {
  const nonce = new Uint8Array(12);
  const block = utf8("known-answer probe block 0123456");
  const [x, y] = await Promise.all([
    gcmEncrypt(a, nonce, block, block),
    gcmEncrypt(b, nonce, block, block),
  ]);
  return Buffer.from(x).equals(Buffer.from(y));
}
