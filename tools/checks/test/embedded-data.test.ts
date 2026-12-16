import { describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { checkEmbeddedData } from "#src/checks/embedded-data.ts";
import type { EmbeddedData } from "#src/embedded-data.ts";
import { memoryRepo } from "#src/repo.ts";
import { rulesOf } from "./support.ts";

const sha256 = (bytes: Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

const CONTENT = new TextEncoder().encode("synthetic model data\n");
const SHIPPED = gzipSync(CONTENT);
const STORE = "node_modules/.bun/@synthetic+data@1.0.0/node_modules/@synthetic/data";

const RECORD: EmbeddedData = {
  package: "@synthetic/data",
  version: "1.0.0",
  file: "model/data.gz",
  sha256: sha256(SHIPPED),
  contentSha256: sha256(CONTENT),
  licence: "Apache-2.0",
  source: "synthetic",
};

const LOCK = `{
  "lockfileVersion": 1,
  "packages": {
    "@synthetic/data": ["@synthetic/data@1.0.0", "", {}, "sha512-x"],
  },
}
`;

const repo = (files: Record<string, string | Uint8Array>) =>
  memoryRepo({
    "bun.lock": LOCK,
    [`${STORE}/package.json`]: JSON.stringify({ name: "@synthetic/data" }),
    [`${STORE}/model/data.gz`]: SHIPPED,
    ...files,
  });

describe("check:embedded-data", () => {
  test("passes when the installed file has the recorded hashes", () => {
    const report = checkEmbeddedData(repo({}), [RECORD]);
    expect(report.violations).toEqual([]);
    expect(report.summary).toBe("1 embedded data file(s) checked");
  });

  test("fails on a changed file, and on changed content behind the same gzip framing", () => {
    const changed = gzipSync(new TextEncoder().encode("other model data\n"));
    expect(
      rulesOf(checkEmbeddedData(repo({ [`${STORE}/model/data.gz`]: changed }), [RECORD])),
    ).toEqual(["embedded-data/hash"]);
    const record = { ...RECORD, contentSha256: sha256(new Uint8Array([1])) };
    expect(rulesOf(checkEmbeddedData(repo({}), [record]))).toEqual(["embedded-data/hash"]);
  });

  test("fails on a missing file, a package not installed, or a disallowed data licence", () => {
    const missing = { ...RECORD, file: "model/other.gz" };
    expect(rulesOf(checkEmbeddedData(repo({}), [missing]))).toEqual(["embedded-data/missing"]);
    const notInstalled = memoryRepo({ "bun.lock": LOCK });
    expect(rulesOf(checkEmbeddedData(notInstalled, [RECORD]))).toEqual([
      "embedded-data/not-installed",
    ]);
    const gpl = { ...RECORD, licence: "GPL-3.0-only" };
    expect(rulesOf(checkEmbeddedData(repo({}), [gpl]))).toEqual(["embedded-data/licence"]);
  });

  test("does not apply to a package that is not in bun.lock", () => {
    const other = { ...RECORD, version: "2.0.0" };
    expect(checkEmbeddedData(repo({}), [other]).violations).toEqual([]);
  });
});
