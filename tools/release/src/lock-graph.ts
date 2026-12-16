import { keyToNames, type LockedPackage, type Lockfile } from "@aa/tools-checks/lockfile";
import { PRODUCT_ROOTS } from "@aa/tools-checks/sources";

/**
 * True for the workspaces whose code ships in the binary: the root (whose dependencies are the
 * approved run-time list) and every product workspace under packages/ and apps/. tools/* and
 * all devDependencies are build and test tooling.
 */
export function isShippedWorkspace(path: string): boolean {
  return path === "" || PRODUCT_ROOTS.some((root) => path.startsWith(`${root}/`));
}

/**
 * Resolves `dep` as Node would from the package at `parent` (a bun.lock key or a workspace's
 * package name): the most deeply nested copy first, then each enclosing folder, then the top.
 */
function resolveKey(
  keys: ReadonlyMap<string, LockedPackage>,
  parent: readonly string[],
  dep: string,
): string | undefined {
  for (let depth = parent.length; depth >= 0; depth--) {
    const key = [...parent.slice(0, depth), dep].join("/");
    if (keys.has(key)) return key;
  }
  return undefined;
}

/** The resolved package graph of bun.lock, by bun.lock key. */
export interface LockGraph {
  /** Keys the shipped workspaces need directly at run time, sorted. */
  readonly roots: readonly string[];
  /** For each package key, the keys of the packages it requires at run time, sorted. */
  readonly edges: ReadonlyMap<string, readonly string[]>;
}

/**
 * Resolves every dependency, optional and peer dependency in bun.lock to the key Node would load.
 * Names bun.lock cannot resolve (an optional peer that is not installed) are left out.
 */
export function lockGraph(lock: Lockfile): LockGraph {
  const keys = new Map(lock.packages.map((pkg) => [pkg.key, pkg]));
  const resolveAll = (parent: readonly string[], deps: readonly string[]) => {
    const found = deps.flatMap((dep) => resolveKey(keys, parent, dep) ?? []);
    return [...new Set(found)].sort();
  };
  const roots = lock.workspaces
    .filter((w) => isShippedWorkspace(w.path))
    .flatMap((w) => resolveAll(w.path === "" ? [] : [w.name], w.runtime));
  const edges = new Map(
    lock.packages.map((pkg) => [pkg.key, resolveAll(keyToNames(pkg.key), pkg.requires)]),
  );
  return { roots: [...new Set(roots)].sort(), edges };
}

/** The bun.lock keys of every third-party package the shipped workspaces need at run time. */
export function runtimeClosure(graph: LockGraph): ReadonlySet<string> {
  const found = new Set(graph.roots);
  const queue = [...graph.roots];
  for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
    for (const dep of graph.edges.get(key) ?? []) {
      if (!found.has(dep)) {
        found.add(dep);
        queue.push(dep);
      }
    }
  }
  return found;
}
