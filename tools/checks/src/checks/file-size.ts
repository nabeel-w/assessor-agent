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

/**
 * ASD's ISM OSCAL release, vendored byte for byte so the SHA-256s its manifest pins match the
 * published files (#84): third-party data like bun.lock, so not measured (guardrail 9).
 */
export const VENDORED_ISM_DIR = "packages/assets/src/ism/";

/** Owner specs under docs/, bun.lock and the vendored ISM release are exempt; tests and fixtures are measured (A1). */
const isSized = (path: string) =>
  SIZED_FILE.test(path) &&
  !path.startsWith("docs/") &&
  !path.startsWith(VENDORED_ISM_DIR) &&
  !path.endsWith(LOCKFILE);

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
