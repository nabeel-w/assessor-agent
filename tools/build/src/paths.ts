import { realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { DIST } from "#src/command.ts";

/** A relative, `/`-separated path with no `.` or `..` parts, on one line. */
export function isSafeRelativePath(path: string): boolean {
  if (path === "" || path.startsWith("/") || /[\\\r\n\0]/.test(path)) return false;
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/**
 * A folder under the repo's dist/ (never dist/ itself), which a clean build may delete safely:
 * the only kind of output folder the release tool writes to.
 */
export const isDistSubfolder = (dir: string): boolean =>
  dir.startsWith(`${DIST}/`) && isSafeRelativePath(dir);

/** An output folder the build tool may write to: dist/ or a folder under it. */
export const isBuildOutDir = (dir: string): boolean => dir === DIST || isDistSubfolder(dir);

/** Errors of `realpath` that mean the path, or part of it, is not there (yet). */
const NOT_THERE = new Set(["ENOENT", "ENOTDIR"]);

/**
 * The real path `path` will have once created: the real path of its nearest existing ancestor
 * (symbolic links followed), with the rest of `path` appended.
 */
export function realPathOf(path: string): string {
  const rest: string[] = [];
  for (let dir = resolve(path); ; dir = dirname(dir)) {
    try {
      return join(realpathSync(dir), ...rest);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "";
      if (!NOT_THERE.has(code) || dirname(dir) === dir) throw error;
      rest.unshift(basename(dir));
    }
  }
}

/**
 * Whether `dir` (relative to `root`) stays in `root`'s real dist/ once symbolic links are
 * followed, so a link under dist/ cannot send a build's output elsewhere (PR #105 review note 1).
 * The text checks above cannot see links; this one reads the file system.
 */
export function staysInRealDist(root: string, dir: string): boolean {
  const realDist = realPathOf(join(root, DIST));
  const real = realPathOf(join(root, dir));
  return real === realDist || real.startsWith(`${realDist}${sep}`);
}
