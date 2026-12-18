#!/usr/bin/env bun
/**
 * CI scope: does a push or pull request change anything CI checks? A change to documentation
 * only is skipped by CI's verify, build and smoke jobs (.github/actions/scope, docs/ci.md).
 *
 * Usage: git diff --name-only <base> <head> | bun tools/checks/src/ci-scope.ts
 * Prints `run=true` or `run=false` (a line for $GITHUB_OUTPUT) and, on stderr, why.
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

/** True when the path is documentation that no build, test or repo check reads. */
export function isDocsOnly(path: string): boolean {
  if (DOCS_READ_BY_CODE.includes(path)) return false;
  return (
    DOCS_DIRS.some((dir) => path.startsWith(dir)) ||
    DOCS_FILES.has(path) ||
    ROOT_MARKDOWN.test(path)
  );
}

/** The changed paths CI has to check: every path that is not documentation only. */
export function pathsNeedingCi(paths: readonly string[]): string[] {
  return paths.filter((path) => !isDocsOnly(path));
}

/** Changed paths from `git diff --name-only` output, one per line. */
export function parsePaths(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

async function main(): Promise<void> {
  const paths = parsePaths(await Bun.stdin.text());
  const needing = pathsNeedingCi(paths);
  const run = needing.length > 0;
  process.stdout.write(`run=${run}\n`);
  const reason = run
    ? `${needing.length} of ${paths.length} changed files need CI, first: ${needing[0]}`
    : `all ${paths.length} changed files are documentation only`;
  process.stderr.write(`ci-scope: ${reason}\n`);
}

if (import.meta.main) await main();
