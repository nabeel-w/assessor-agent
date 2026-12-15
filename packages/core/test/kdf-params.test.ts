import { describe, expect, test } from "bun:test";
import { ARGON2ID_PARAMS, Argon2idParams } from "#src/kdf-params.ts";

describe("Argon2idParams", () => {
  test("the default is the spec's cost: m = 64 MiB, t = 3, p = 1", () => {
    expect(ARGON2ID_PARAMS).toEqual({ memoryKiB: 65_536, passes: 3, parallelism: 1 });
    expect(Object.isFrozen(ARGON2ID_PARAMS)).toBe(true);
    expect(Argon2idParams.safeParse(ARGON2ID_PARAMS).success).toBe(true);
  });

  test.each([
    { memoryKiB: 65_535, passes: 3, parallelism: 1 },
    { memoryKiB: 65_536, passes: 2, parallelism: 1 },
    { memoryKiB: 65_536, passes: 3, parallelism: 0 },
    { memoryKiB: 64, passes: 1, parallelism: 1 },
  ])("refuses a cost below the floor: %o", (params) => {
    expect(Argon2idParams.safeParse(params).success).toBe(false);
  });

  test.each([
    { memoryKiB: 262_145, passes: 3, parallelism: 1 },
    { memoryKiB: 1_048_576, passes: 3, parallelism: 1 },
    { memoryKiB: 65_536, passes: 9, parallelism: 1 },
    { memoryKiB: 65_536, passes: 16, parallelism: 1 },
    { memoryKiB: 65_536, passes: 3, parallelism: 9 },
  ])("refuses a cost above the ceiling: %o", (params) => {
    expect(Argon2idParams.safeParse(params).success).toBe(false);
  });

  test("accepts the ceilings themselves: m = 256 MiB, t = 8, p = 8", () => {
    const ceiling = { memoryKiB: 262_144, passes: 8, parallelism: 8 };
    expect(Argon2idParams.safeParse(ceiling).success).toBe(true);
  });

  test("refuses fractions and unknown keys", () => {
    expect(Argon2idParams.safeParse({ ...ARGON2ID_PARAMS, passes: 3.5 }).success).toBe(false);
    expect(Argon2idParams.safeParse({ ...ARGON2ID_PARAMS, version: 19 }).success).toBe(false);
  });
});
