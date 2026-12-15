import { z } from "zod";
import { Argon2idParams } from "#src/kdf-params.ts";

/** Version of the wrapped-key record; bound into each wrap's associated data. */
export const KEY_WRAPS_FORMAT_VERSION = 1;

/** Bytes (a salt or an `@aa/crypto` sealed blob) as base64: `engagement.toml` has no byte type. */
const Base64Bytes = z.base64().min(1);

/**
 * The engagement data key (DK) wrapped three ways, as stored in `engagement.toml` (BUILD-SPEC,
 * Key hierarchy). All of it is on the spec's plaintext list: Argon2 parameters and salt, and
 * wrapped keys. `keychain` is absent when no OS keychain was available at `aa init`; `recovery`
 * is absent when the assessor declined a recovery key. The passphrase wrap is mandatory.
 */
export const EngagementKeyWraps = z.strictObject({
  formatVersion: z.literal(KEY_WRAPS_FORMAT_VERSION),
  keychain: Base64Bytes.optional(),
  passphrase: z.strictObject({
    argon2id: Argon2idParams,
    salt: Base64Bytes,
    sealed: Base64Bytes,
  }),
  recovery: Base64Bytes.optional(),
});
export type EngagementKeyWraps = z.infer<typeof EngagementKeyWraps>;
