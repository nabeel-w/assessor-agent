import { expect, test } from "bun:test";
import { KEY_BYTES } from "#src/key-material.ts";
import { randomBytes } from "#src/random.ts";
import { zeroise } from "#src/zeroise.ts";

test("zeroise overwrites every buffer it is given with zeros", () => {
  const a = randomBytes(KEY_BYTES);
  const b = Uint8Array.of(1, 2, 3);
  zeroise(a, b);
  expect(a.every((byte) => byte === 0)).toBe(true);
  expect(b).toEqual(new Uint8Array(3));
  zeroise();
});

test("zeroise of a view clears only that view", () => {
  const whole = new Uint8Array(8).fill(0xff);
  zeroise(whole.subarray(2, 6));
  expect([...whole]).toEqual([0xff, 0xff, 0, 0, 0, 0, 0xff, 0xff]);
});

test("randomBytes returns the requested length, different each time", () => {
  expect(randomBytes(0).byteLength).toBe(0);
  expect(randomBytes(100_000).byteLength).toBe(100_000);
  expect(Buffer.from(randomBytes(KEY_BYTES)).equals(Buffer.from(randomBytes(KEY_BYTES)))).toBe(
    false,
  );
});
