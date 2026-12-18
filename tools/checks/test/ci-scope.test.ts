import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import fc from "fast-check";
import {
  ciScope,
  DOCS_READ_BY_CODE,
  describeScope,
  isDocsOnly,
  mayChangeBinary,
  parsePaths,
} from "#src/ci-scope.ts";

const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");
const SCRIPT = resolve(import.meta.dir, "..", "src", "ci-scope.ts");

const DOCS = [
  "docs/release.md",
  "docs/decisions/0001-platform-spike.md",
  "changelog/v0.1.2.md",
  "changelog/README.md",
  "AGENTS.md",
  "CONTRIBUTING.md",
  ".github/ISSUE_TEMPLATE/task.yml",
  ".github/pull_request_template.md",
  ".github/CODEOWNERS",
];

/** Paths that need tests but cannot change the binary. */
const TESTS_ONLY = [
  "packages/llm/test/probe.test.ts",
  "apps/cli/test/compiled-binary.ts",
  "packages/eval/test/matrix/workflow.test.ts",
  "tools/build/test/command.test.ts",
  "tools/checks/src/ci-scope.ts",
  "tools/release/src/cli.ts",
  "tools/spike/src/build.ts",
  ".github/workflows/eval.yml",
  ".github/workflows/release.yml",
  "biome.json",
];

/** Paths that may change the binary, so CI builds and smokes it. */
const BINARY = [
  "packages/llm/src/index.ts",
  "packages/rules/README.md",
  "packages/eval/fixtures/pack/labels.json",
  "apps/cli/package.json",
  "apps/cli/src/main.ts",
  "tools/build/src/command.ts",
  "bun.lock",
  "package.json",
  "bunfig.toml",
  "tsconfig.json",
  ".bun-version",
  ".github/workflows/ci.yml",
  ".github/actions/scope/action.yml",
  "README.md",
];

describe("ci-scope paths", () => {
  test("documentation, changelog files and root Markdown are docs only", () => {
    for (const path of DOCS) {
      expect(isDocsOnly(path)).toBe(true);
      expect(mayChangeBinary(path)).toBe(false);
    }
  });

  test("tests, repo tools, other workflows and lint config need tests but no build", () => {
    for (const path of TESTS_ONLY) {
      expect(isDocsOnly(path)).toBe(false);
      expect(mayChangeBinary(path)).toBe(false);
    }
  });

  test("product code, manifests, CI's own workflow and documents code reads need a build", () => {
    for (const path of BINARY) {
      expect(isDocsOnly(path)).toBe(false);
      expect(mayChangeBinary(path)).toBe(true);
    }
  });

  test("documents that code or tests read need CI, and each still exists", () => {
    for (const path of DOCS_READ_BY_CODE) {
      expect(isDocsOnly(path)).toBe(false);
      expect(existsSync(resolve(REPO_ROOT, path))).toBe(true);
    }
  });

  test("a path outside the named folders is never skipped and always builds", () => {
    const segment = fc.stringMatching(/^[a-z0-9_-]{1,8}$/);
    fc.assert(
      fc.property(
        fc.constantFrom("packages/core/src", "apps/cli/src", "tools/build/src", "eval", "x"),
        fc.array(segment, { minLength: 1, maxLength: 3 }),
        fc.constantFrom(".ts", ".json", ".yml", ""),
        (root, parts, ext) => mayChangeBinary(`${root}/${parts.join("/")}${ext}`),
      ),
    );
  });

  test("anything under a package's test folder needs tests and no build", () => {
    const segment = fc.stringMatching(/^[a-z0-9_-]{1,8}$/);
    fc.assert(
      fc.property(
        fc.constantFrom("packages", "apps", "tools"),
        segment,
        fc.array(segment, { minLength: 1, maxLength: 3 }),
        (root, name, parts) => {
          const path = `${root}/${name}/test/${parts.join("/")}.ts`;
          return !isDocsOnly(path) && !mayChangeBinary(path);
        },
      ),
    );
  });
});

describe("ciScope", () => {
  test("the widest need among the paths wins", () => {
    expect(ciScope(["docs/tui.md", "changelog/v0.1.2.md"])).toEqual({
      verify: false,
      build: false,
      reason: undefined,
    });
    expect(ciScope(["docs/tui.md", "packages/ui/test/app.test.tsx"])).toEqual({
      verify: true,
      build: false,
      reason: "packages/ui/test/app.test.tsx",
    });
    expect(ciScope(["packages/ui/test/app.test.tsx", "packages/ui/src/app.tsx"])).toEqual({
      verify: true,
      build: true,
      reason: "packages/ui/src/app.tsx",
    });
    expect(ciScope([])).toEqual({ verify: false, build: false, reason: undefined });
  });

  test("describes each outcome with the path that decided it", () => {
    expect(describeScope(ciScope(["docs/a.md", "AGENTS.md"]), 2)).toBe(
      "skip: all 2 changed files are documentation only",
    );
    expect(describeScope(ciScope(["biome.json"]), 1)).toContain("test only: biome.json");
    expect(describeScope(ciScope(["bun.lock"]), 1)).toContain("build and test: bun.lock");
  });

  test("parses git diff output, ignoring blank lines", () => {
    expect(parsePaths("docs/a.md\n\n  packages/x.ts \n")).toEqual(["docs/a.md", "packages/x.ts"]);
  });

  test("the command prints the lines for $GITHUB_OUTPUT", async () => {
    const run = async (input: string) => {
      const proc = Bun.spawn(["bun", SCRIPT], { stdin: new Blob([input]), stderr: "pipe" });
      return (await new Response(proc.stdout).text()).trim();
    };
    expect(await run("docs/release.md\nAGENTS.md\n")).toBe("verify=false\nbuild=false");
    expect(await run("docs/release.md\ntools/release/src/cli.ts\n")).toBe(
      "verify=true\nbuild=false",
    );
    expect(await run("docs/release.md\npackages/core/src/index.ts\n")).toBe(
      "verify=true\nbuild=true",
    );
  });
});
