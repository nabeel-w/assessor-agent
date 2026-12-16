import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256Of } from "@aa/crypto";
import {
  type BundleCheckInput,
  checkBundle,
  checkRunningBundle,
} from "#src/doctor/bundle-check.ts";

const hex = (c: string) => c.repeat(64);
const AA = "/opt/assessor-agent/bun-linux-x64/aa";
const SUMS = "/opt/assessor-agent/SHA256SUMS";

/** A synthetic bundle: the given SHA256SUMS text (or none) and the binary's hash. */
function bundle(sums: string | undefined, binaryHash = hex("a")): BundleCheckInput {
  return {
    execPath: AA,
    readText: async (path) => (path === SUMS ? sums : undefined),
    hashFile: async (path) => {
      if (path !== AA) throw new Error(`unexpected read of ${path}`);
      return binaryHash;
    },
  };
}

describe("checkBundle", () => {
  test("passes when the binary matches its line in the bundle's SHA256SUMS", async () => {
    const sums = `${hex("b")}  LICENCES.md\n${hex("a")}  bun-linux-x64/aa\n`;
    expect(await checkBundle(bundle(sums))).toEqual({
      name: "bundle",
      status: "ok",
      detail: "bun-linux-x64/aa matches the bundle's SHA256SUMS",
    });
  });

  test("fails when the binary changed after it was unpacked", async () => {
    const result = await checkBundle(bundle(`${hex("a")}  bun-linux-x64/aa\n`, hex("c")));
    expect(result.status).toBe("failed");
    expect(result.detail).toContain("does not match");
  });

  test("fails on a SHA256SUMS that cannot be parsed", async () => {
    const result = await checkBundle(bundle("not a checksum line\n"));
    expect(result).toEqual({
      name: "bundle",
      status: "failed",
      detail: "the bundle's SHA256SUMS cannot be read",
    });
  });

  test("fails when the binary cannot be read", async () => {
    const input = bundle(`${hex("a")}  bun-linux-x64/aa\n`);
    const result = await checkBundle({
      ...input,
      hashFile: () => Promise.reject(new Error("EACCES")),
    });
    expect(result.status).toBe("failed");
  });

  test("skips a binary that is not in a bundle", async () => {
    expect((await checkBundle(bundle(undefined))).status).toBe("skipped");
  });

  test("skips a binary the SHA256SUMS beside it does not list", async () => {
    const result = await checkBundle(bundle(`${hex("a")}  bun-darwin-arm64/aa\n`));
    expect(result).toEqual({
      name: "bundle",
      status: "skipped",
      detail: "SHA256SUMS beside it does not list bun-linux-x64/aa",
    });
  });
});

describe("checkRunningBundle", () => {
  const dir = mkdtempSync(join(tmpdir(), "aa-bundle-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test("hashes the real file, streamed, and compares it with SHA256SUMS", async () => {
    mkdirSync(join(dir, "bun-linux-x64"));
    const binary = join(dir, "bun-linux-x64", "aa");
    writeFileSync(binary, "synthetic binary\n");
    const digest = sha256Of(new TextEncoder().encode("synthetic binary\n")).toHex();
    writeFileSync(join(dir, "SHA256SUMS"), `${digest}  bun-linux-x64/aa\n`);
    expect((await checkRunningBundle(binary)).status).toBe("ok");
    writeFileSync(binary, "changed\n");
    expect((await checkRunningBundle(binary)).status).toBe("failed");
  });

  test("skips the process running these tests, which is not in a bundle", async () => {
    expect((await checkRunningBundle()).status).toBe("skipped");
  });
});
