import { type AeadKey, importAeadKey } from "#src/aead.ts";
import { KEY_BYTES } from "#src/key-material.ts";
import { randomBytes } from "#src/random.ts";
import { unwrap } from "./bytes.ts";

export async function randomAeadKey(): Promise<AeadKey> {
  return unwrap(await importAeadKey(randomBytes(KEY_BYTES)));
}
