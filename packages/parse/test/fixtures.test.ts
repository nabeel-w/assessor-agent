import { describe, expect, test } from "bun:test";
import { FIXTURES, readFixture } from "./support/fixtures.ts";

describe("committed fixtures", () => {
  test.each(Object.keys(FIXTURES))("%s matches its builder", async (name) => {
    const build = FIXTURES[name] as () => Uint8Array | Promise<Uint8Array>;
    expect(Buffer.from(await readFixture(name)).equals(Buffer.from(await build()))).toBe(true);
  });
});
