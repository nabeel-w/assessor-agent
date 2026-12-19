import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { isPlainRelativePath } from "@aa/core";
import { DIST } from "#src/command.ts";

/**
 * A folder under the repo's dist/ (never dist/ itself), which a clean build may delete safely:
 * the only kind of output folder the release tool writes to.
 */
export const isDistSubfolder = (dir: string): boolean =>
  dir.startsWith(`${DIST}/`) && isPlainRelativePath(dir);

/** An output folder the build tool may write to: dist/ or a folder under it. */
export const isBuildOutDir = (dir: string): boolean => dir === DIST || isDistSubfolder(dir);

/** Errors of `realpath` that mean the path, or part of it, is not there (yet). */
const NOT_THERE = new Set(["ENOENT", "ENOTDIR"]);

/** How many dangling links `realPathOf` follows before it gives up, as the OS does for a loop. */
const MAX_LINKS = 40;

/** The target a dangling symbolic link at `path` names, or undefined if `path` is not a link. */
function danglingTarget(path: string): string | undefined {
  try {
    return lstatSync(path).isSymbolicLink()
      ? resolve(dirname(path), readlinkSync(path))
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The real path `path` will have once created: the real path of its nearest existing ancestor
 * (symbolic links followed), with the rest of `path` appended. A dangling link is followed to
 * the path it names, because writing through it creates that path.
 */
export function realPathOf(path: string, links = 0): string {
  const rest: string[] = [];
  for (let dir = resolve(path); ; dir = dirname(dir)) {
    try {
      return join(realpathSync(dir), ...rest);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "";
      if (!NOT_THERE.has(code) || dirname(dir) === dir) throw error;
      const target = danglingTarget(dir);
      if (target !== undefined) {
        if (links >= MAX_LINKS) throw error;
        return realPathOf(join(target, ...rest), links + 1);
      }
      rest.unshift(basename(dir));
    }
  }
}

/** True if `path` is a symbolic link or a Windows junction; false for anything else, or nothing. */
function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Whether `dir` (relative to `root`) stays in `root`'s real dist/ once symbolic links are
 * followed, so a link under dist/ cannot send a build's output elsewhere (PR #105 review note 1).
 * A dist/ that is itself a link is refused too: whatever it points at would be emptied and
 * written as if it were the repo's own output folder. The text checks above cannot see links;
 * this one reads the file system. A path that cannot be resolved (a link loop) is refused.
 */
export function staysInRealDist(root: string, dir: string): boolean {
  if (isLink(join(root, DIST))) return false;
  try {
    const realDist = realPathOf(join(root, DIST));
    const real = realPathOf(join(root, dir));
    return real === realDist || real.startsWith(`${realDist}${sep}`);
  } catch {
    // A link loop, or a folder that cannot be read: nothing proves it stays in dist/.
    return false;
  }
}
