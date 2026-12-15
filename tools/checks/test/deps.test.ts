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
