import { describe, expect, test } from "bun:test";
import { checkDeps } from "#src/checks/deps.ts";
import { checkNetwork } from "#src/checks/network.ts";
import { areaOf } from "#src/sources.ts";
import { repoWith, rulesOf } from "./support.ts";

describe("product code and test code (#92)", () => {
  test("a fixtures folder is test code only outside src", () => {
    expect(areaOf("packages/eval", "packages/eval/fixtures/a.ts")).toBe("test");
    expect(areaOf("packages/parse", "packages/parse/test/fixtures/a.ts")).toBe("test");
    expect(areaOf("packages/parse", "packages/parse/lib/fixtures/a.ts")).toBe("test");
    expect(areaOf("packages/parse", "packages/parse/src/fixtures/a.ts")).toBe("src");
    expect(areaOf("packages/parse", "packages/parse/src/x/fixtures/a.ts")).toBe("src");
  });

  test("a fixtures folder under src is checked as product code", () => {
    const report = checkNetwork(
      repoWith({ "packages/parse/src/fixtures/hidden.ts": "fetch(u);\n" }),
    );
    expect(rulesOf(report)).toEqual(["network/fetch"]);
  });

  test.each([
    ['import { x } from "../../test/support.ts";'],
    ['export * from "../../test/helpers/a.ts";'],
    ['import "#src/../test/support.ts";'],
    ['const m = await import("../../fixtures/a.ts");'],
  ])("product code may not import test code: %s", (code) => {
    const report = checkDeps(repoWith({ "packages/parse/src/x/leak.ts": `${code}\n` }));
    expect(rulesOf(report)).toEqual(["deps/test-code"]);
  });

  test("test code may import test code and product code", () => {
    const report = checkDeps(
      repoWith({
        "packages/parse/test/a.test.ts": 'import "./support.ts";\nimport "../src/index.ts";\n',
        "packages/parse/src/ok.ts": 'import "./fixtures/table.ts";\n',
        "packages/parse/src/fixtures/table.ts": "export const T = 1;\n",
      }),
    );
    expect(report.violations).toEqual([]);
  });
});

describe("the audit seal writer (#106)", () => {
  test("only audit.ts and store.ts in packages/store may name sealWriterOf", () => {
    const report = checkDeps(
      repoWith({
        "packages/store/src/audit.ts":
          'import { sealWriterOf } from "#src/store.ts";\nexport const w = sealWriterOf;\n',
        "packages/store/src/store.ts": "export const sealWriterOf = () => undefined;\n",
        "packages/store/test/store.test.ts":
          'import { sealWriterOf } from "#src/store.ts";\nimport "#src/audit.ts";\n',
      }),
    );
    expect(report.violations).toEqual([]);
  });

  test.each([
    ['export { sealWriterOf } from "#src/store.ts";'],
    ['import * as S from "./store.ts";\nexport const w = S.sealWriterOf;'],
    ['export * from "#src/store.ts";'],
    ['export * from "./audit.ts";'],
    ['export { writeAuditSeal } from "#src/audit.ts";'],
  ])("the store's index may not re-export it: %s", (code) => {
    const report = checkDeps(repoWith({ "packages/store/src/index.ts": `${code}\n` }));
    expect(rulesOf(report)).toEqual(["deps/seal-writer"]);
  });
});
