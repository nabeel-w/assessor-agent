import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listFiles, sha256File, writeSums } from "#src/files.ts";

/** A synthetic release folder; nothing in it is client data. */
const dir = mkdtempSync(join(tmpdir(), "aa-release-test-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

mkdirSync(join(dir, "bun-linux-x64"));
writeFileSync(join(dir, "bun-linux-x64", "aa"), "abc");
writeFileSync(join(dir, "Z.md"), "");
writeFileSync(join(dir, "SHA256SUMS.minisig"), "signature");

describe("files", () => {
  test("lists files recursively, sorted by code unit, with /", () => {
    expect(listFiles(dir)).toEqual(["SHA256SUMS.minisig", "Z.md", "bun-linux-x64/aa"]);
  });

  test("hashes with SHA-256 (FIPS 180-2 test vectors)", async () => {
    expect(await sha256File(join(dir, "bun-linux-x64", "aa"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(await sha256File(join(dir, "Z.md"))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  test("writeSums lists every file but the checksums file and its signature", async () => {
    const digests = await writeSums(dir);
    expect(digests.map((d) => d.path)).toEqual(["Z.md", "bun-linux-x64/aa"]);
    expect(await Bun.file(join(dir, "SHA256SUMS")).text()).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  Z.md\n" +
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  bun-linux-x64/aa\n",
    );
    expect((await writeSums(dir)).map((d) => d.path)).toEqual(["Z.md", "bun-linux-x64/aa"]);
  });
});
