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

/**
 * The bun.lock keys of every third-party package the shipped workspaces need at run time,
 * following dependencies, optional and peer dependencies. Names bun.lock cannot resolve (an
 * optional peer that is not installed) are skipped.
 */
export function runtimeClosure(lock: Lockfile): ReadonlySet<string> {
  const keys = new Map(lock.packages.map((pkg) => [pkg.key, pkg]));
  const found = new Set<string>();
  const queue: string[] = [];
  const visit = (parent: readonly string[], dep: string) => {
    const key = resolveKey(keys, parent, dep);
    if (key === undefined || found.has(key)) return;
    found.add(key);
    queue.push(key);
  };
  for (const workspace of lock.workspaces.filter((w) => isShippedWorkspace(w.path))) {
    const parent = workspace.path === "" ? [] : [workspace.name];
    for (const dep of workspace.runtime) visit(parent, dep);
  }
  for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
    for (const dep of keys.get(key)?.requires ?? []) visit(keyToNames(key), dep);
  }
  return found;
}
