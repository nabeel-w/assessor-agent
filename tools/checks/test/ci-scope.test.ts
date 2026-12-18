import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import fc from "fast-check";
import { DOCS_READ_BY_CODE, isDocsOnly, parsePaths, pathsNeedingCi } from "#src/ci-scope.ts";

const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");
const SCRIPT = resolve(import.meta.dir, "..", "src", "ci-scope.ts");

describe("ci-scope", () => {
  test("documentation, changelog files and root Markdown are docs only", () => {
    for (const path of [
      "docs/release.md",
      "docs/decisions/0001-platform-spike.md",
      "changelog/v0.1.2.md",
      "changelog/README.md",
      "AGENTS.md",
      "CONTRIBUTING.md",
      ".github/ISSUE_TEMPLATE/task.yml",
      ".github/pull_request_template.md",
      ".github/CODEOWNERS",
    ]) {
      expect(isDocsOnly(path)).toBe(true);
    }
  });

  test("code, workflows, manifests and Markdown inside packages need CI", () => {
    for (const path of [
      "packages/llm/src/index.ts",
      "packages/rules/README.md",
      "apps/cli/package.json",
      "bun.lock",
      ".bun-version",
      "biome.json",
      ".github/workflows/ci.yml",
      ".github/actions/scope/action.yml",
      "tools/checks/src/ci-scope.ts",
    ]) {
      expect(isDocsOnly(path)).toBe(false);
    }
  });

  test("documents that code or tests read need CI, and each still exists", () => {
    for (const path of DOCS_READ_BY_CODE) {
      expect(isDocsOnly(path)).toBe(false);
      expect(existsSync(resolve(REPO_ROOT, path))).toBe(true);
    }
  });

  test("a change needs CI when any one path does", () => {
    expect(pathsNeedingCi(["docs/tui.md", "changelog/v0.1.2.md"])).toEqual([]);
    expect(pathsNeedingCi(["docs/tui.md", "packages/ui/src/app.tsx"])).toEqual([
      "packages/ui/src/app.tsx",
    ]);
    expect(pathsNeedingCi([])).toEqual([]);
  });

  test("anything outside the documentation folders needs CI", () => {
    const segment = fc.stringMatching(/^[a-z0-9_-]{1,8}$/);
    fc.assert(
      fc.property(
        fc.constantFrom("packages", "apps", "tools", ".github/workflows", "eval"),
        fc.array(segment, { minLength: 1, maxLength: 3 }),
        fc.constantFrom(".ts", ".md", ".json", ".yml", ""),
        (root, parts, ext) => !isDocsOnly(`${root}/${parts.join("/")}${ext}`),
      ),
    );
  });

  test("parses git diff output, ignoring blank lines", () => {
    expect(parsePaths("docs/a.md\n\n  packages/x.ts \n")).toEqual(["docs/a.md", "packages/x.ts"]);
  });

  test("the command prints the line for $GITHUB_OUTPUT", async () => {
    const run = async (input: string) => {
      const proc = Bun.spawn(["bun", SCRIPT], { stdin: new Blob([input]), stderr: "pipe" });
      return (await new Response(proc.stdout).text()).trim();
    };
    expect(await run("docs/release.md\nAGENTS.md\n")).toBe("run=false");
    expect(await run("docs/release.md\npackages/core/src/index.ts\n")).toBe("run=true");
  });
});
