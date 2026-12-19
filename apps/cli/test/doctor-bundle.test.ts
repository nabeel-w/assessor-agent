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
/** Built with `join`, as the check builds them, so the test holds on Windows too. */
const SUMS = join("/opt/assessor-agent", "SHA256SUMS");
const SIG = join("/opt/assessor-agent", "SHA256SUMS.minisig");

/**
 * A synthetic bundle: the given SHA256SUMS text (or none), the binary's hash, and whether the
 * minisign signature sits beside it (a release) or not (a test build).
 */
function bundle(
  sums: string | undefined,
  binaryHash = hex("a"),
  { signed = true, execPath = AA } = {},
): BundleCheckInput {
  const files = new Map([
    [SUMS, sums],
    [SIG, signed ? "untrusted comment: signature\n" : undefined],
  ]);
  return {
    execPath,
    readText: async (path) => files.get(path),
    hashFile: async (path) => {
      if (path !== execPath) throw new Error(`unexpected read of ${path}`);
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
      detail:
        "bun-linux-x64/aa matches the bundle's SHA256SUMS (integrity only; its signature is checked with minisign when installing)",
    });
  });

  test("says when the signature is missing beside SHA256SUMS: a test build (#113)", async () => {
    const result = await checkBundle(
      bundle(`${hex("a")}  bun-linux-x64/aa\n`, hex("a"), { signed: false }),
    );
    expect(result.status).toBe("ok");
    expect(result.detail).toContain("no SHA256SUMS.minisig beside it: a test build");
  });

  test("reads a SHA256SUMS whose lines end in CRLF (#113)", async () => {
    const result = await checkBundle(
      bundle(`${hex("b")}  LICENCES.md\r\n${hex("a")}  bun-linux-x64/aa\r\n`),
    );
    expect(result.status).toBe("ok");
  });

  test("points a re-signed macOS test build at the re-sign, not a new copy (#113)", async () => {
    const execPath = "/opt/assessor-agent/bun-darwin-x64/aa";
    const sums = `${hex("a")}  bun-darwin-x64/aa\n`;
    const test = await checkBundle(bundle(sums, hex("c"), { signed: false, execPath }));
    expect(test.status).toBe("failed");
    expect(test.detail).toContain("re-signed ad hoc");
    const release = await checkBundle(bundle(sums, hex("c"), { execPath }));
    expect(release.detail).toEndWith("copy it again");
    expect(release.detail).not.toContain("re-signed");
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
      detail: "the bundle's SHA256SUMS cannot be read: line 1 is not a valid, unique checksum line",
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
