import { posix } from "node:path";
import { isRecord } from "#src/json.ts";
import type { Repo } from "#src/repo.ts";

export const LOCKFILE = "bun.lock";

/** One third-party package pinned in bun.lock. */
export interface LockedPackage {
  /** The key in bun.lock's `packages`, which encodes the hoisted install path. */
  readonly key: string;
  readonly name: string;
  readonly version: string;
  /** True if the package is only installed on some platforms (it has `os` or `cpu`). */
  readonly platformSpecific: boolean;
}

/** Splits `name@version`, where the name may itself start with `@`. */
function splitNameVersion(spec: string): { name: string; version: string } | undefined {
  const at = spec.lastIndexOf("@");
  if (at <= 0) return undefined;
  return { name: spec.slice(0, at), version: spec.slice(at + 1) };
}

/**
 * Third-party packages in bun.lock (workspace packages left out), or undefined if bun.lock is
 * missing or cannot be parsed.
 */
export function readLockedPackages(repo: Repo): LockedPackage[] | undefined {
  const text = repo.readText(LOCKFILE);
  if (text === undefined) return undefined;
  let lock: unknown;
  try {
    lock = Bun.JSONC.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(lock) || !isRecord(lock.packages)) return undefined;
  const out: LockedPackage[] = [];
  for (const [key, value] of Object.entries(lock.packages)) {
    if (!Array.isArray(value) || typeof value[0] !== "string") continue;
    const parsed = splitNameVersion(value[0]);
    if (parsed === undefined || parsed.version.startsWith("workspace:")) continue;
    const meta: unknown = value[2];
    const platformSpecific = isRecord(meta) && ("os" in meta || "cpu" in meta);
    out.push({ key, ...parsed, platformSpecific });
  }
  return out;
}

/** Splits a bun.lock key such as `ink/@scope/name` into package names. */
function keyToNames(key: string): string[] {
  const names: string[] = [];
  const parts = key.split("/");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] as string;
    if (part.startsWith("@") && i + 1 < parts.length) names.push(`${part}/${parts[++i]}`);
    else names.push(part);
  }
  return names;
}

/**
 * Path of the installed package.json for a locked package, trying Bun's isolated store
 * (`node_modules/.bun/<name>@<version>[+hash]`) and then the hoisted layout.
 */
export function installedManifestPath(repo: Repo, pkg: LockedPackage): string | undefined {
  const storeName = `${pkg.name.replace("/", "+")}@${pkg.version}`;
  const storeDirs = repo
    .listDir("node_modules/.bun")
    .filter((dir) => dir === storeName || dir.startsWith(`${storeName}+`))
    .sort();
  const hoisted = posix.join(
    "node_modules",
    keyToNames(pkg.key).join("/node_modules/"),
    "package.json",
  );
  const candidates = [
    ...storeDirs.map((dir) => `node_modules/.bun/${dir}/node_modules/${pkg.name}/package.json`),
    hoisted,
  ];
  return candidates.find((path) => repo.readText(path) !== undefined);
}
