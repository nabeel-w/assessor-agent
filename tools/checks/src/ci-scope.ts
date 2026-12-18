#!/usr/bin/env bun
/**
 * CI scope: which of CI's jobs does a push or pull request need (.github/actions/scope,
 * docs/ci.md)? Each changed path needs one of three things:
 *
 * - nothing: documentation that no build, test or repo check reads
 * - tests: code, tests and configuration that cannot change the shipped binary, such as test
 *   files, the repo checks, the release tool and the other workflows (static checks and tests)
 * - everything: anything else, which may change the binary (tests, then build and smoke)
 *
 * A path the lists below do not name needs everything, so a new folder is never skipped.
 *
 * Usage: git diff --name-only <base> <head> | bun tools/checks/src/ci-scope.ts
 * Prints `verify=<bool>` and `build=<bool>` (lines for $GITHUB_OUTPUT) and, on stderr, why.
 * Built-in modules only, so CI runs it without `bun install`.
 */

/**
 * Documents that code or tests read, so a change to one can fail CI: the provider guide test
 * reads docs/providers.md and the README, and the offline bundle ships the three guides.
 */
export const DOCS_READ_BY_CODE: readonly string[] = [
  "README.md",
  "docs/providers.md",
  "docs/offline-install.md",
  "docs/model-setup.md",
  "docs/pilot-support.md",
];

/** Folders that hold only documentation: owner specs and guides, changelog files, issue forms. */
const DOCS_DIRS = ["docs/", "changelog/", ".github/ISSUE_TEMPLATE/"];

/** Single documentation files outside those folders. */
const DOCS_FILES = new Set([".github/pull_request_template.md", ".github/CODEOWNERS"]);

/** A Markdown file at the repo root (AGENTS.md, CONTRIBUTING.md, SECURITY.md and the like). */
const ROOT_MARKDOWN = /^[^/]+\.md$/;

/** Tools that are never compiled into the binary: repo checks, release tool, platform spike. */
const TOOLS_OUTSIDE_BINARY = ["tools/checks/", "tools/release/", "tools/spike/"];

/** A test folder inside a workspace package: `<packages|apps|tools>/<name>/test/...`. */
const PACKAGE_TEST_DIR = /^(packages|apps|tools)\/[^/]+\/test\//;

/** A workflow file other than CI's own; tests read some of them (the evaluation workflows). */
const OTHER_WORKFLOW = /^\.github\/workflows\/(?!ci\.yml$)[^/]+$/;

/** Configuration read only by the linter. */
const LINT_CONFIG = new Set(["biome.json"]);

/** True when the path is documentation that no build, test or repo check reads. */
export function isDocsOnly(path: string): boolean {
  if (DOCS_READ_BY_CODE.includes(path)) return false;
  return (
    DOCS_DIRS.some((dir) => path.startsWith(dir)) ||
    DOCS_FILES.has(path) ||
    ROOT_MARKDOWN.test(path)
  );
}

/** True when a change to the path may change the shipped binary, so CI builds and smokes it. */
export function mayChangeBinary(path: string): boolean {
  if (isDocsOnly(path)) return false;
  return !(
    TOOLS_OUTSIDE_BINARY.some((dir) => path.startsWith(dir)) ||
    PACKAGE_TEST_DIR.test(path) ||
    OTHER_WORKFLOW.test(path) ||
    LINT_CONFIG.has(path)
  );
}

/** What a change needs: `verify` for static checks and tests, `build` for build and smoke. */
export interface CiScope {
  verify: boolean;
  build: boolean;
  /** The first path that needs the widest job, to say why. */
  reason: string | undefined;
}

/** The jobs a set of changed paths needs. Building implies verifying. */
export function ciScope(paths: readonly string[]): CiScope {
  const binary = paths.find(mayChangeBinary);
  if (binary !== undefined) return { verify: true, build: true, reason: binary };
  const code = paths.find((path) => !isDocsOnly(path));
  return { verify: code !== undefined, build: false, reason: code };
}

/** Changed paths from `git diff --name-only` output, one per line. */
export function parsePaths(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** Why the scope is what it is, for the job's log. */
export function describeScope(scope: CiScope, total: number): string {
  if (scope.build) return `build and test: ${scope.reason} may change the binary`;
  if (scope.verify) return `test only: ${scope.reason} needs tests, no changed file is built`;
  return `skip: all ${total} changed files are documentation only`;
}

async function main(): Promise<void> {
  const paths = parsePaths(await Bun.stdin.text());
  const scope = ciScope(paths);
  process.stdout.write(`verify=${scope.verify}\nbuild=${scope.build}\n`);
  process.stderr.write(`ci-scope: ${describeScope(scope, paths.length)}\n`);
}

if (import.meta.main) await main();
