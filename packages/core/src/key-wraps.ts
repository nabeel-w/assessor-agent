import { z } from "zod";
import { ARGON2_SALT_BYTES, Argon2idParams } from "#src/kdf-params.ts";

/** Version of the wrapped-key record; bound into each wrap's associated data. */
export const KEY_WRAPS_FORMAT_VERSION = 1;

/**
 * Bytes of one wrapped data key: an `@aa/crypto` sealed blob of a 32-byte key, that is the
 * version byte, the 12-byte nonce, 32 bytes of ciphertext and the 16-byte tag.
 */
export const WRAPPED_KEY_BYTES = 1 + 12 + 32 + 16;

/** Decoded length of padded base64 text, without decoding it (the text is checked first). */
const decodedLength = (text: string): number =>
  (text.length / 4) * 3 - (text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0);

/**
 * Exactly `bytes` bytes as base64: `engagement.toml` has no byte type. A wrong length is refused
 * at parse time, like any other change to the file.
 */
const Base64Bytes = (bytes: number) =>
  z.base64().refine((text) => decodedLength(text) === bytes, `must encode ${bytes} bytes`);

const WrappedKey = Base64Bytes(WRAPPED_KEY_BYTES);

/**
 * The engagement data key (DK) wrapped three ways, as stored in `engagement.toml` (BUILD-SPEC,
 * Key hierarchy). All of it is on the spec's plaintext list: Argon2 parameters and salt, and
 * wrapped keys. `keychain` is absent when no OS keychain was available at `aa init`; `recovery`
 * is absent when the assessor declined a recovery key. The passphrase wrap is mandatory.
 */
export const EngagementKeyWraps = z.strictObject({
  formatVersion: z.literal(KEY_WRAPS_FORMAT_VERSION),
  keychain: WrappedKey.optional(),
  passphrase: z.strictObject({
    argon2id: Argon2idParams,
    salt: Base64Bytes(ARGON2_SALT_BYTES),
    sealed: WrappedKey,
  }),
  recovery: WrappedKey.optional(),
});
export type EngagementKeyWraps = z.infer<typeof EngagementKeyWraps>;
