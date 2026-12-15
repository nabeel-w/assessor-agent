import { z } from "zod";

/**
 * Argon2id cost for the passphrase key (BUILD-SPEC, Key hierarchy): m = 64 MiB, t = 3, p = 1.
 * This is also the floor: stored parameters below it are refused, so neither a tampered
 * `engagement.toml` nor a test profile can weaken the passphrase wrap.
 */
const ARGON2ID_FLOOR = { memoryKiB: 65_536, passes: 3, parallelism: 1 } as const;

/**
 * Argon2id parameters as stored in `engagement.toml` (one of the plaintext items the spec lists).
 * The ceilings bound memory and time, so a tampered file cannot exhaust the machine at unlock.
 */
export const Argon2idParams = z.strictObject({
  memoryKiB: z.number().int().min(ARGON2ID_FLOOR.memoryKiB).max(1_048_576),
  passes: z.number().int().min(ARGON2ID_FLOOR.passes).max(16),
  parallelism: z.number().int().min(ARGON2ID_FLOOR.parallelism).max(8),
});
export type Argon2idParams = z.infer<typeof Argon2idParams>;

/** The parameters every new engagement uses. */
export const ARGON2ID_PARAMS: Argon2idParams = Object.freeze({ ...ARGON2ID_FLOOR });
