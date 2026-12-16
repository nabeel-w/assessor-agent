import { posix } from "node:path";
import type { Repo } from "#src/repo.ts";

/** A specifier with Windows separators (Bun resolves them on every OS) written with `/`. */
export const withSlashes = (specifier: string) => specifier.replace(/\\+/g, "/");

/**
 * True if a path or specifier has a segment named `name`. Case is ignored, and so are the
 * trailing dots and spaces Windows drops, because both name the same folder on some file systems.
 */
const hasSegment = (path: string, name: string) =>
  withSlashes(path)
    .split("/")
    .some((segment) => segment.toLowerCase().replace(/[. ]+$/, "") === name);

/** True if a path or specifier has a `node_modules` segment. */
export const hasNodeModules = (path: string) => hasSegment(path, "node_modules");

/** True if a path or specifier has a `dist` segment: build output, which no check scans. */
export const hasBuildOutput = (path: string) => hasSegment(path, "dist");

/** The file extensions Bun tries, in place of a code extension or after the path. */
const EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"];
const CODE_EXTENSION = /\.(?:[cm]?[jt]sx?|json)$/;

/**
 * The repo path a relative or `#src/` specifier written in `file` names, before symlinks are
 * followed; undefined for any other specifier. `#src/*` maps to the workspace's `src/*`.
 */
export function localTarget(
  file: string,
  workspace: string,
  specifier: string,
): string | undefined {
  if (specifier.startsWith(".")) return posix.join(posix.dirname(file), specifier);
  if (specifier.startsWith("#src/")) return posix.join(workspace, "src", specifier.slice(5));
  return undefined;
}

/** The files Bun may load for `target`: itself, with each code extension, or a folder's index. */
function candidates(target: string): string[] {
  const stem = target.replace(CODE_EXTENSION, "");
  return [
    target,
    ...EXTENSIONS.flatMap((ext) => [`${stem}${ext}`, `${target}${ext}`, `${target}/index${ext}`]),
  ];
}

/** `path` with its deepest existing ancestor (itself included) resolved through symlinks. */
function realAncestorPath(repo: Repo, path: string): string | undefined {
  const segments = path.split("/");
  for (let depth = segments.length; depth >= 0; depth--) {
    const real = repo.realPath(segments.slice(0, depth).join("/"));
    if (real !== undefined) return posix.join(real, ...segments.slice(depth));
  }
  return undefined;
}

/**
 * Every real path `target` may load: the target with its existing ancestors resolved, and each
 * file Bun could pick for it, resolved. Symlinks (and folders such as `node_modules` that hold
 * them) can lead outside the workspace although the path looks inside it.
 */
export function realTargets(repo: Repo, target: string): string[] {
  const reals = candidates(target).map((path) => repo.realPath(path));
  return [realAncestorPath(repo, target), ...reals].filter(
    (real): real is string => real !== undefined,
  );
}

/** True if `path` is not `dir` or inside it. */
export const leaves = (path: string, dir: string) => path !== dir && !path.startsWith(`${dir}/`);
