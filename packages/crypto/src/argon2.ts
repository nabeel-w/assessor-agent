import { argon2Sync } from "node:crypto";
import {
  ARGON2_SALT_BYTES,
  ARGON2ID_PARAMS,
  Argon2idParams,
  aaError,
  err,
  type Result,
} from "@aa/core";
import { type AeadKey, importAeadKey } from "#src/aead.ts";
import { KEY_BYTES } from "#src/key-material.ts";
import { zeroise } from "#src/zeroise.ts";

/** Defined in `@aa/core`, which checks the stored salt's length when parsing `engagement.toml`. */
export { ARGON2_SALT_BYTES };

/** Cost in the shape `argon2id` takes, without the floor that `Argon2idParams` enforces. */
export interface Argon2idCost {
  readonly memoryKiB: number;
  readonly passes: number;
  readonly parallelism: number;
}

export interface Argon2idInput {
  readonly password: Uint8Array<ArrayBuffer>;
  readonly salt: Uint8Array<ArrayBuffer>;
  readonly cost: Argon2idCost;
  readonly tagLength: number;
  readonly secret?: Uint8Array<ArrayBuffer>;
  readonly associatedData?: Uint8Array<ArrayBuffer>;
}

/**
 * Raw Argon2id (RFC 9106, version 0x13) through `node:crypto` `argon2Sync`, the only
 * implementation that returns raw bytes (P0-T5: `Bun.password` returns a PHC string). It enforces
 * no minimum cost, so it is not exported from the package: product code reaches Argon2id only
 * through `derivePassphraseKey`, whose parameters must pass `Argon2idParams`. Throws on invalid
 * input; blocks the thread for the whole computation.
 */
export function argon2id(input: Argon2idInput): Uint8Array<ArrayBuffer> {
  const tag = argon2Sync("argon2id", {
    message: input.password,
    nonce: input.salt,
    memory: input.cost.memoryKiB,
    passes: input.cost.passes,
    parallelism: input.cost.parallelism,
    tagLength: input.tagLength,
    ...(input.secret ? { secret: input.secret } : {}),
    ...(input.associatedData ? { associatedData: input.associatedData } : {}),
  });
  return new Uint8Array(tag.buffer, tag.byteOffset, tag.byteLength);
}

const REFUSED = aaError("SECURITY_REFUSED", "Argon2id parameters or salt are not acceptable");
const DERIVE_FAILED = aaError("INTERNAL_UNEXPECTED", "Passphrase key derivation failed");
/**
 * A passphrase with a lone surrogate is malformed input, not tampering or a policy refusal: the
 * user typed (or pasted) text that is not Unicode, and can type it again. It is refused because
 * UTF-8 encoding would replace every lone surrogate with U+FFFD, so different strings would
 * derive the same key. The message never echoes the passphrase.
 */
const MALFORMED_PASSPHRASE = aaError(
  "USER_INVALID_ARGUMENT",
  "Passphrase is not well-formed Unicode text",
);

/**
 * The passphrase key: Argon2id(passphrase, 16-byte salt) as a non-extractable AES-256-GCM key.
 * Parameters below the spec's cost or above its ceilings, and salts of the wrong length, are
 * refused with SECURITY_REFUSED: they come from `engagement.toml`, which an attacker may edit.
 * A passphrase that is not well-formed UTF-16 (a lone surrogate) is USER_INVALID_ARGUMENT.
 * The passphrase is NFC-normalised, so the same text typed on any platform gives the same key.
 * Its encoded bytes and the raw key are zeroised; the string itself cannot be (see `zeroise`).
 */
export async function derivePassphraseKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  params: Argon2idParams = ARGON2ID_PARAMS,
): Promise<Result<AeadKey>> {
  const cost = Argon2idParams.safeParse(params);
  if (!cost.success || salt.byteLength !== ARGON2_SALT_BYTES) return err(REFUSED);
  if (!passphrase.isWellFormed()) return err(MALFORMED_PASSPHRASE);
  const password = new TextEncoder().encode(passphrase.normalize("NFC"));
  let raw: Uint8Array<ArrayBuffer> | undefined;
  try {
    raw = argon2id({ password, salt, cost: cost.data, tagLength: KEY_BYTES });
    return await importAeadKey(raw);
  } catch {
    return err(DERIVE_FAILED);
  } finally {
    zeroise(password, ...(raw ? [raw] : []));
  }
}
