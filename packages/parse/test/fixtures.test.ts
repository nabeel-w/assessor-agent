import { describe, expect, test } from "bun:test";
import { FIXTURES } from "./support/fixtures.ts";

const fixture = (name: string) => Bun.file(new URL(`./fixtures/${name}`, import.meta.url));

describe("committed fixtures", () => {
  test.each(Object.keys(FIXTURES))("%s matches its builder", async (name) => {
    const build = FIXTURES[name] as () => Uint8Array;
    expect(Buffer.from(await fixture(name).arrayBuffer()).equals(build())).toBe(true);
  });
});
