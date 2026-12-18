import { describe, expect, test } from "bun:test";
import { VECTOR_SHARD_CAPACITY } from "@aa/core";
import { shardCountOf } from "#src/sign-table.ts";

describe("shardCountOf", () => {
  test("every shard is full but the last, and shards past the end hold none", () => {
    const total = 2 * VECTOR_SHARD_CAPACITY + 5;
    expect(shardCountOf(total, 0)).toBe(VECTOR_SHARD_CAPACITY);
    expect(shardCountOf(total, 1)).toBe(VECTOR_SHARD_CAPACITY);
    expect(shardCountOf(total, 2)).toBe(5);
    expect(shardCountOf(total, 3)).toBe(0);
    expect(shardCountOf(VECTOR_SHARD_CAPACITY, 0)).toBe(VECTOR_SHARD_CAPACITY);
    expect(shardCountOf(0, 0)).toBe(0);
  });
});
