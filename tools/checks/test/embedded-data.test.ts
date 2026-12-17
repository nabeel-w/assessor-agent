import { describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { checkEmbeddedData } from "#src/checks/embedded-data.ts";
import { EMBEDDED_DATA, type EmbeddedData } from "#src/embedded-data.ts";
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
  importedBy: "packages/assets/src/embedded.ts",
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

const IMPORTER = `import data from "@synthetic/data/model/data.gz" with { type: "file" };\n`;

const repo = (files: Record<string, string | Uint8Array>) =>
  memoryRepo({
    "bun.lock": LOCK,
    "packages/assets/src/embedded.ts": IMPORTER,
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
    const importer = { "packages/assets/src/embedded.ts": IMPORTER.replace("data.gz", "other.gz") };
    expect(rulesOf(checkEmbeddedData(repo(importer), [missing]))).toEqual([
      "embedded-data/missing",
    ]);
    const notInstalled = memoryRepo({
      "bun.lock": LOCK,
      "packages/assets/src/embedded.ts": IMPORTER,
    });
    expect(rulesOf(checkEmbeddedData(notInstalled, [RECORD]))).toEqual([
      "embedded-data/not-installed",
    ]);
    const gpl = { ...RECORD, licence: "GPL-3.0-only" };
    expect(rulesOf(checkEmbeddedData(repo({}), [gpl]))).toEqual(["embedded-data/licence"]);
  });

  test("fails on a record whose package and version are not in bun.lock", () => {
    const other = { ...RECORD, version: "2.0.0" };
    expect(rulesOf(checkEmbeddedData(repo({}), [other]))).toEqual(["embedded-data/not-locked"]);
    const unlocked = repo({ "bun.lock": '{ "lockfileVersion": 1, "packages": {} }' });
    expect(rulesOf(checkEmbeddedData(unlocked, [RECORD]))).toEqual(["embedded-data/not-locked"]);
  });

  test("does not apply when nothing imports the package and bun.lock has no version of it", () => {
    const none = memoryRepo({ "bun.lock": '{ "lockfileVersion": 1, "packages": {} }' });
    expect(checkEmbeddedData(none, [RECORD])).toEqual({
      violations: [],
      summary: "0 embedded data file(s) checked",
    });
  });

  test("fails unless the source file imports exactly the recorded file", () => {
    const importer = "packages/assets/src/embedded.ts";
    const otherFile = IMPORTER.replace("model/data.gz", "model/older.gz");
    expect(rulesOf(checkEmbeddedData(repo({ [importer]: otherFile }), [RECORD]))).toEqual([
      "embedded-data/import",
    ]);
    const both = `${IMPORTER}${otherFile.replace("import data", "import older")}`;
    expect(rulesOf(checkEmbeddedData(repo({ [importer]: both }), [RECORD]))).toEqual([
      "embedded-data/import",
    ]);
    expect(rulesOf(checkEmbeddedData(repo({ [importer]: "export {};\n" }), [RECORD]))).toEqual([
      "embedded-data/import",
    ]);
  });

  test("fails when another product file imports from the recorded package", () => {
    const stray = "packages/parse/src/ocr/extra.ts";
    const otherFile = IMPORTER.replace("model/data.gz", "model/older.gz");
    const report = checkEmbeddedData(repo({ [stray]: otherFile }), [RECORD]);
    expect(rulesOf(report)).toEqual(["embedded-data/importer"]);
    expect(report.violations[0]?.file).toBe(stray);
    const sameFile = checkEmbeddedData(repo({ [stray]: IMPORTER }), [RECORD]);
    expect(rulesOf(sameFile)).toEqual(["embedded-data/importer"]);
  });

  test("applies when only another product file imports the package", () => {
    const strayOnly = memoryRepo({
      "bun.lock": '{ "lockfileVersion": 1, "packages": {} }',
      "apps/cli/src/extra.ts": IMPORTER,
    });
    expect(rulesOf(checkEmbeddedData(strayOnly, [RECORD])).sort()).toEqual([
      "embedded-data/import",
      "embedded-data/importer",
      "embedded-data/not-locked",
    ]);
  });

  test("ignores test code, which never reaches the binary", () => {
    const testFile = "packages/parse/test/support/ocr.ts";
    expect(checkEmbeddedData(repo({ [testFile]: IMPORTER }), [RECORD]).violations).toEqual([]);
  });

  test("the repo's own record matches what packages/assets imports", () => {
    const [record] = EMBEDDED_DATA;
    expect(record?.importedBy).toBe("packages/assets/src/embedded.ts");
  });
});
