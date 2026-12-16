import { describe, expect, test } from "bun:test";
import { checkDeps } from "#src/checks/deps.ts";
import { cleanFiles, repoWith } from "./support.ts";

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** The ingest manifest with another `imports` field (undefined drops it). */
const ingestManifest = (imports: unknown) =>
  json({ ...JSON.parse(cleanFiles()["packages/ingest/package.json"] ?? "{}"), imports });

const findings = (files: Record<string, string>) =>
  checkDeps(repoWith(files))
    .violations.filter((v) => v.rule === "deps/resolution-config")
    .map((v) => v.file);

describe("check:deps refuses module resolution config", () => {
  test.each([
    [{ "#src/*": "./src/*", "#audit": "@aa/store/audit" }],
    [{ "#src/*": "./src/*", "#t": "@aa/store/testing" }],
    [{ "#src/*": "./src/*", "#net": "node:net" }],
    [{ "#src/*": "../store/src/*" }],
    [{ "#src/*": ["./src/*"] }],
    [{}],
    [undefined],
  ])("a workspace package.json with imports %j", (imports) => {
    expect(findings({ "packages/ingest/package.json": ingestManifest(imports) })).toEqual([
      "packages/ingest/package.json",
    ]);
  });

  test("an import through an extra imports entry is refused even though check:deps sees no path", () => {
    const report = checkDeps(
      repoWith({
        "packages/ingest/package.json": ingestManifest({
          "#src/*": "./src/*",
          "#audit": "@aa/store/audit",
        }),
        "packages/ingest/src/zz-probe.ts": 'import { writeAuditSeal } from "#audit";\n',
      }),
    );
    expect(report.violations.map((v) => v.rule)).toEqual(["deps/resolution-config"]);
  });

  test.each([
    ["packages/ingest/tsconfig.json"],
    ["packages/ingest/src/tsconfig.json"],
    ["packages/ingest/tsconfig.build.json"],
    ["packages/ingest/jsconfig.json"],
    ["apps/cli/test/tsconfig.json"],
    ["packages/tsconfig.json"],
    ["apps/jsconfig.json"],
    ["packages/ingest/bunfig.toml"],
  ])("a config file at %s", (path) => {
    const config = json({ compilerOptions: { paths: { zaudit: ["../store/src/audit.ts"] } } });
    expect(findings({ [path]: config })).toEqual([path]);
  });

  test.each([
    [{ compilerOptions: { paths: { zaudit: ["packages/store/src/audit.ts"] } } }],
    [{ compilerOptions: { baseUrl: "." } }],
    [{ compilerOptions: { rootDirs: ["packages/ingest/src", "packages/store/src"] } }],
    [{ extends: "./config/base.json" }],
    [{ extends: ["./tsconfig.base.json", "some-shared-config"] }],
  ])("a root tsconfig with %j", (config) => {
    expect(findings({ "tsconfig.json": json(config) })).toEqual(["tsconfig.json"]);
    expect(findings({ "tsconfig.base.json": json(config) })).toEqual(["tsconfig.base.json"]);
  });

  test("a root tsconfig that is not plain JSON, so it cannot be checked", () => {
    expect(findings({ "jsconfig.json": "{ // paths hidden here\n}\n" })).toEqual(["jsconfig.json"]);
  });

  test("allows the repo's own layout: root configs that extend each other, no path mapping", () => {
    const files = {
      "tsconfig.base.json": json({ compilerOptions: { strict: true, module: "Preserve" } }),
      "tsconfig.json": json({ extends: "./tsconfig.base.json", include: ["packages/*/src/**/*"] }),
      "tools/checks/tsconfig.json": json({ compilerOptions: { baseUrl: "." } }),
      "packages/ingest/src/config.json": json({ paths: "not a tsconfig" }),
    };
    expect(findings(files)).toEqual([]);
  });
});
