import type { Argon2idCost } from "#src/argon2.ts";

/**
 * Test-only Argon2id cost (64 KiB, one pass), so property tests can run hundreds of derivations.
 * It lives under `test/` and is far below the `Argon2idParams` floor, so product code cannot
 * select it: `derivePassphraseKey` refuses it (see argon2.test.ts), and the raw `argon2id` that
 * accepts it is not exported from `@aa/crypto`.
 */
export const ARGON2ID_TEST_COST: Argon2idCost = Object.freeze({
  memoryKiB: 64,
  passes: 1,
  parallelism: 1,
});
