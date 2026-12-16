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
