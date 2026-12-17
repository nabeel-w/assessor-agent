import { describe, expect, test } from "bun:test";
import { checkDeps } from "#src/checks/deps.ts";
import { WORKSPACE_GRAPH } from "#src/graph.ts";
import { memoryRepo } from "#src/repo.ts";
import { cleanFiles, repoWith, rulesOf } from "./support.ts";

describe("check:deps", () => {
  test("passes on a clean repo", () => {
    expect(checkDeps(memoryRepo(cleanFiles())).violations).toEqual([]);
  });

  test("fails on an import the graph does not allow, in src and test", () => {
    const report = checkDeps(
      repoWith({
        "packages/parse/src/bad.ts": 'import { seal } from "@aa/crypto";\n',
        "packages/parse/test/bad.test.ts": 'const s = await import("@aa/store/sub");\n',
        "packages/core/src/self.ts": 'export * from "@aa/core";\n',
      }),
    );
    expect(report.violations).toEqual([
      {
        file: "packages/core/src/self.ts",
        line: 1,
        rule: "deps/graph",
        message: "packages/core may not import @aa/core",
      },
      {
        file: "packages/parse/src/bad.ts",
        line: 1,
        rule: "deps/graph",
        message: "packages/parse may not import @aa/crypto",
      },
      {
        file: "packages/parse/test/bad.test.ts",
        line: 1,
        rule: "deps/graph",
        message: "packages/parse may not import @aa/store",
      },
    ]);
  });

  test("fails when product code imports a package's test support, but not test code", () => {
    const report = checkDeps(
      repoWith({
        "apps/cli/src/leak.ts": 'import { memoryAssets } from "@aa/controls/testing";\n',
        "apps/cli/src/leak2.ts":
          'export * from "@aa/controls/testing";\nconst t = await import("@aa/controls\\\\testing");\n',
        "apps/cli/test/ok.test.ts": 'import { memoryAssets } from "@aa/controls/testing";\n',
        "packages/controls/fixtures/ok.ts": 'export * from "@aa/assets";\n',
      }),
    );
    expect(report.violations).toEqual([
      {
        file: "apps/cli/src/leak.ts",
        line: 1,
        rule: "deps/test-support",
        message: '"@aa/controls/testing" is test support; only test code may import it',
      },
      {
        file: "apps/cli/src/leak2.ts",
        line: 1,
        rule: "deps/test-support",
        message: '"@aa/controls/testing" is test support; only test code may import it',
      },
      {
        file: "apps/cli/src/leak2.ts",
        line: 2,
        rule: "deps/graph",
        message: "apps/cli may not import @aa/controls\\\\testing",
      },
      {
        file: "apps/cli/src/leak2.ts",
        line: 2,
        rule: "deps/test-support",
        message: '"@aa/controls\\\\testing" is test support; only test code may import it',
      },
    ]);
  });

  test("lets only the audit package's product code import @aa/store/audit", () => {
    const report = checkDeps(
      repoWith({
        "packages/audit/src/ok.ts": 'import { AUDIT_TABLE } from "@aa/store/audit";\n',
        "packages/ingest/src/bad.ts": 'import { writeAuditSeal } from "@aa/store/audit";\n',
        "packages/ingest/test/ok.test.ts": 'import { AUDIT_TABLE } from "@aa/store/audit";\n',
      }),
    );
    expect(report.violations).toEqual([
      {
        file: "packages/ingest/src/bad.ts",
        line: 1,
        rule: "deps/restricted-entry",
        message: '"@aa/store/audit" is for packages/audit only',
      },
    ]);
  });

  test.each([
    ['import.meta.require("@aa/store/audit");', "deps/restricted-entry"],
    ['import.meta["require"]("@aa/store/audit");', "deps/restricted-entry"],
    ['import.meta.require("../node_modules/@aa/store/src/audit.ts");', "deps/node-modules"],
    ['import.meta.require("@aa/store/testing");', "deps/test-support"],
    ['process.mainModule.require("@aa/store/audit");', "deps/restricted-entry"],
    ['process.mainModule?.require("@aa/store/audit");', "deps/restricted-entry"],
  ])("sees import.meta.require and mainModule.require as an import: %s", (code, rule) => {
    const report = checkDeps(repoWith({ "packages/ingest/src/zz-probe.ts": `${code}\n` }));
    expect(rulesOf(report)).toEqual([rule]);
  });

  test("allows every import the graph lists", () => {
    const report = checkDeps(
      repoWith({
        "packages/agent/src/ok.ts":
          'import "@aa/llm";\nimport "@aa/audit";\nimport "@aa/controls";\n',
      }),
    );
    expect(report.violations).toEqual([]);
  });

  test("fails when a package.json lists @aa deps that differ from the graph", () => {
    const report = checkDeps(
      repoWith({
        "packages/crypto/package.json": JSON.stringify({
          name: "@aa/crypto",
          imports: { "#src/*": "./src/*" },
          exports: { ".": "./src/index.ts" },
          dependencies: { "@aa/store": "workspace:*" },
        }),
      }),
    );
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]?.rule).toBe("deps/manifest");
    expect(report.violations[0]?.message).toContain("missing @aa/core");
    expect(report.violations[0]?.message).toContain("not allowed @aa/store");
  });

  test("fails on a relative import that leaves the package, but not on one inside it", () => {
    const report = checkDeps(
      repoWith({
        "packages/rules/src/a/deep.ts": 'import { x } from "../b.ts";\nimport "./c.ts";\n',
        "packages/rules/src/escape.ts": 'import { y } from "../../store/src/index.ts";\n',
        "packages/rules/test/escape.test.ts": 'import "../../core/src/index.ts";\n',
      }),
    );
    expect(rulesOf(report)).toEqual(["deps/relative-escape", "deps/relative-escape"]);
    expect(report.violations.map((v) => v.file).sort()).toEqual([
      "packages/rules/src/escape.ts",
      "packages/rules/test/escape.test.ts",
    ]);
  });

  test("fails on a backslash relative path that leaves the package", () => {
    const report = checkDeps(
      repoWith({
        "packages/parse/src/win.ts": 'import { x } from "..\\\\..\\\\core\\\\src\\\\index.ts";\n',
        "packages/parse/src/ok.ts": 'import { y } from ".\\\\inner\\\\y.ts";\n',
      }),
    );
    expect(report.violations.map((v) => `${v.file} ${v.rule}`)).toEqual([
      "packages/parse/src/win.ts deps/relative-escape",
    ]);
  });

  test.each([
    ['import { writeAuditSeal } from "../node_modules/@aa/store/src/audit.ts";'],
    ['import { writeAuditSeal } from "./node_modules/@aa/store/src/audit.ts";'],
    ['import { writeAuditSeal } from "../../node_modules/@aa/store/src/audit.ts";'],
    ['import { writeAuditSeal } from "..\\\\node_modules\\\\@aa\\\\store\\\\src\\\\audit.ts";'],
    ['import { writeAuditSeal } from ".\\\\node_modules/@aa/store/src/audit.ts";'],
    ['import { writeAuditSeal } from "../NODE_MODULES/@aa/store/src/audit.ts";'],
    ['import { writeAuditSeal } from "../Node_Modules./@aa/store/src/audit.ts";'],
    ['import { memoryAssets } from "../node_modules/@aa/store/test/support/testing.ts";'],
    ['const s = await import("../node_modules/@aa/store/src/index.ts");'],
    ['import "#src/../node_modules/@aa/store/src/audit.ts";'],
    ['import "node_modules/@aa/store/src/audit.ts";'],
  ])("fails on an import through node_modules, in any slash style or case: %s", (code) => {
    const report = checkDeps(
      repoWith({
        "packages/ingest/src/zz-probe.ts": code,
        "packages/ingest/test/zz-probe.test.ts": code,
      }),
    );
    expect(report.violations.map((v) => `${v.file} ${v.rule}`)).toEqual([
      "packages/ingest/src/zz-probe.ts deps/node-modules",
      "packages/ingest/test/zz-probe.test.ts deps/node-modules",
    ]);
  });

  test.each([
    ['import { x } from "../dist/x.ts";'],
    ['import "#src/../dist/x.ts";'],
    ['const m = await import("./DIST/x.ts");'],
    ['const m = require("..\\\\dist.\\\\x.ts");'],
    ['export * from "../dist/x.ts";'],
  ])("fails on an import from a dist folder, which no check scans: %s", (code) => {
    const report = checkDeps(
      repoWith({
        "packages/ingest/dist/x.ts": 'export * from "@aa/store/audit";\n',
        "packages/ingest/src/zz-probe.ts": code,
      }),
    );
    expect(report.violations.map((v) => `${v.file} ${v.rule}`)).toEqual([
      "packages/ingest/src/zz-probe.ts deps/build-output",
    ]);
  });

  test("allows a local file merely named like dist, and a package's own dist entry", () => {
    const code =
      'import "./distance.ts";\nimport "./dist-notes/x.ts";\nimport "fflate/dist/x.js";\n';
    expect(checkDeps(repoWith({ "packages/parse/src/zz.ts": code })).violations).toEqual([]);
  });

  test("fails on a #src import that leaves the package, but not on one inside it", () => {
    const report = checkDeps(
      repoWith({
        "packages/rules/src/ok.ts": 'import "#src/index.ts";\n',
        "packages/rules/src/escape.ts": 'import "#src/../../store/src/index.ts";\n',
      }),
    );
    expect(report.violations.map((v) => `${v.file} ${v.rule}`)).toEqual([
      "packages/rules/src/escape.ts deps/relative-escape",
    ]);
  });

  test.each([
    ['import "/home/user/aa/packages/store/src/index.ts";'],
    ['const s = await import("file:///repo/packages/store/src/index.ts");'],
    ['import "C:\\\\repo\\\\packages\\\\store\\\\src\\\\index.ts";'],
    ['import "C:/repo/packages/store/src/index.ts";'],
  ])("fails on an absolute import path: %s", (code) => {
    expect(rulesOf(checkDeps(repoWith({ "packages/parse/src/abs.ts": code })))).toEqual([
      "deps/absolute",
    ]);
  });

  test("checks every code file in a workspace, tests and fixtures included", () => {
    const report = checkDeps(
      repoWith({
        "packages/parse/lib/x.ts": 'import { x } from "@aa/store";\n',
        "packages/parse/index.ts": 'export * from "@aa/crypto";\n',
        "packages/parse/test/fixtures/hostile.ts": 'import "@aa/store";\n',
      }),
    );
    expect(report.violations.map((v) => v.file).sort()).toEqual([
      "packages/parse/index.ts",
      "packages/parse/lib/x.ts",
      "packages/parse/test/fixtures/hostile.ts",
    ]);
  });

  test("fails on a workspace that is not in the graph", () => {
    const report = checkDeps(repoWith({ "packages/extra/src/index.ts": "export {};\n" }));
    expect(rulesOf(report)).toEqual(["deps/unknown-workspace"]);
  });
});

describe("dependency graph", () => {
  test("has no cycles", () => {
    const visiting = new Set<string>();
    const done = new Set<string>();
    const visit = (workspace: string) => {
      if (done.has(workspace)) return;
      expect(visiting.has(workspace)).toBe(false);
      visiting.add(workspace);
      for (const dep of WORKSPACE_GRAPH[workspace] ?? []) visit(`packages/${dep.slice(4)}`);
      visiting.delete(workspace);
      done.add(workspace);
    };
    for (const workspace of Object.keys(WORKSPACE_GRAPH)) visit(workspace);
  });

  test("lets eval import every package but no app, and the CLI every package but eval", () => {
    const packages = Object.keys(WORKSPACE_GRAPH).filter((w) => w.startsWith("packages/"));
    const all = packages.map((w) => `@aa/${w.slice("packages/".length)}`);
    const withoutEval = all.filter((name) => name !== "@aa/eval").sort();
    expect(WORKSPACE_GRAPH["packages/eval"]).toEqual(withoutEval);
    expect(WORKSPACE_GRAPH["apps/cli"]).toEqual(withoutEval);
    expect(WORKSPACE_GRAPH["packages/core"]).toEqual([]);
    expect(WORKSPACE_GRAPH["packages/parse"]).toEqual(["@aa/core"]);
  });
});
