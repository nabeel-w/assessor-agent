import { z } from "zod";

/**
 * Argon2id cost for the passphrase key (BUILD-SPEC, Key hierarchy): m = 64 MiB, t = 3, p = 1.
 * This is also the floor: stored parameters below it are refused, so neither a tampered
 * `engagement.toml` nor a test profile can weaken the passphrase wrap.
 */
export const ARGON2ID_FLOOR = Object.freeze({
  memoryKiB: 65_536,
  passes: 3,
  parallelism: 1,
} as const);

/**
 * Argon2id parameters as stored in `engagement.toml` (one of the plaintext items the spec lists).
 * The ceilings bound memory and time, so a tampered file cannot exhaust the machine at unlock:
 * m ≤ 256 MiB (4× the spec's cost) keeps unlock inside principle P6's memory budget, and t ≤ 8
 * keeps it to seconds.
 */
export const ARGON2ID_CEILING = Object.freeze({
  memoryKiB: 262_144,
  passes: 8,
  parallelism: 8,
} as const);

export const Argon2idParams = z.strictObject({
  memoryKiB: z.number().int().min(ARGON2ID_FLOOR.memoryKiB).max(ARGON2ID_CEILING.memoryKiB),
  passes: z.number().int().min(ARGON2ID_FLOOR.passes).max(ARGON2ID_CEILING.passes),
  parallelism: z.number().int().min(ARGON2ID_FLOOR.parallelism).max(ARGON2ID_CEILING.parallelism),
});
export type Argon2idParams = z.infer<typeof Argon2idParams>;

/** The passphrase salt is 16 random bytes (BUILD-SPEC, Key hierarchy). */
export const ARGON2_SALT_BYTES = 16;

/** The parameters every new engagement uses. */
export const ARGON2ID_PARAMS: Argon2idParams = Object.freeze({ ...ARGON2ID_FLOOR });
