import { LOCKFILE } from "#src/lockfile.ts";
import { BUILD_DIRS, type Repo, walkFiles } from "#src/repo.ts";
import { WORKSPACE_ROOTS } from "#src/sources.ts";
import type { CheckReport, Violation } from "#src/types.ts";

/** Amendment A1: no source file over this many lines. */
export const MAX_LINES = 500;

const SIZED_FILE = /\.(?:[cm]?[jt]sx?|json|md)$/;

/** Number of lines, not counting a final newline. */
export function countLines(text: string): number {
  if (text === "") return 0;
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

/** Owner specs under docs/ and bun.lock are exempt; tests and fixtures are measured (A1). */
const isSized = (path: string) =>
  SIZED_FILE.test(path) && !path.split("/").includes("docs") && !path.endsWith(LOCKFILE);

/**
 * check:file-size — no source file under packages, apps or tools over 500 lines, tests and
 * fixtures included (Amendment A1). Only node_modules, .git and dist are not walked.
 */
export function checkFileSize(repo: Repo): CheckReport {
  const files = WORKSPACE_ROOTS.flatMap((root) => walkFiles(repo, root, BUILD_DIRS)).filter(
    isSized,
  );
  const violations: Violation[] = [];
  for (const path of files) {
    const lines = countLines(repo.readText(path) ?? "");
    if (lines > MAX_LINES) {
      violations.push({
        file: path,
        line: MAX_LINES + 1,
        rule: "file-size/too-long",
        message: `${lines} lines; the limit is ${MAX_LINES}. Split it by responsibility`,
      });
    }
  }
  return { violations, summary: `${files.length} files measured` };
}
