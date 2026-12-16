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
  /** Subresource integrity of the tarball (`sha512-...`), or "" if bun.lock records none. */
  readonly integrity: string;
  /** Names it needs at run time: dependencies, optional and (non-optional) peer dependencies, sorted. */
  readonly requires: readonly string[];
}

/** One workspace in bun.lock's `workspaces`; the root workspace has path "". */
export interface LockedWorkspace {
  readonly path: string;
  readonly name: string;
  /** Third-party dependencies and optional dependencies (workspace links left out), sorted. */
  readonly runtime: readonly string[];
}

/** The parts of bun.lock the repo tools use. */
export interface Lockfile {
  readonly packages: readonly LockedPackage[];
  readonly workspaces: readonly LockedWorkspace[];
}

const RUN_TIME_FIELDS = ["dependencies", "optionalDependencies", "peerDependencies"] as const;

/** Names in the given dependency maps of a bun.lock entry, skipping `workspace:` links, sorted. */
function dependencyNames(meta: unknown, fields: readonly string[]): string[] {
  if (!isRecord(meta)) return [];
  const names = new Set<string>();
  for (const field of fields) {
    const deps = meta[field];
    if (!isRecord(deps)) continue;
    for (const [name, spec] of Object.entries(deps)) {
      if (!(typeof spec === "string" && spec.startsWith("workspace:"))) names.add(name);
    }
  }
  return [...names].sort();
}

/** Splits `name@version`, where the name may itself start with `@`. */
function splitNameVersion(spec: string): { name: string; version: string } | undefined {
  const at = spec.lastIndexOf("@");
  if (at <= 0) return undefined;
  return { name: spec.slice(0, at), version: spec.slice(at + 1) };
}

function parsePackages(packages: Record<string, unknown>): LockedPackage[] {
  const out: LockedPackage[] = [];
  for (const [key, value] of Object.entries(packages)) {
    if (!Array.isArray(value) || typeof value[0] !== "string") continue;
    const parsed = splitNameVersion(value[0]);
    if (parsed === undefined || parsed.version.startsWith("workspace:")) continue;
    const meta: unknown = value[2];
    const platformSpecific = isRecord(meta) && ("os" in meta || "cpu" in meta);
    const integrity = typeof value[3] === "string" ? value[3] : "";
    const optionalPeers =
      isRecord(meta) && Array.isArray(meta.optionalPeers) ? meta.optionalPeers : [];
    const requires = dependencyNames(meta, RUN_TIME_FIELDS).filter(
      (name) => !optionalPeers.includes(name),
    );
    out.push({ key, ...parsed, platformSpecific, integrity, requires });
  }
  return out;
}

function parseWorkspaces(workspaces: unknown): LockedWorkspace[] {
  if (!isRecord(workspaces)) return [];
  return Object.entries(workspaces).map(([path, value]) => ({
    path,
    name: isRecord(value) && typeof value.name === "string" ? value.name : path,
    runtime: dependencyNames(value, ["dependencies", "optionalDependencies"]),
  }));
}

/** Parses bun.lock's text (JSONC); undefined if it is not a bun.lock. Workspace packages are left out. */
export function parseLockfile(text: string): Lockfile | undefined {
  let lock: unknown;
  try {
    lock = Bun.JSONC.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(lock) || !isRecord(lock.packages)) return undefined;
  return { packages: parsePackages(lock.packages), workspaces: parseWorkspaces(lock.workspaces) };
}

/** bun.lock of the repo, or undefined if it is missing or cannot be parsed. */
export function readLockfile(repo: Repo): Lockfile | undefined {
  const text = repo.readText(LOCKFILE);
  return text === undefined ? undefined : parseLockfile(text);
}

/**
 * Third-party packages in bun.lock (workspace packages left out), or undefined if bun.lock is
 * missing or cannot be parsed.
 */
export function readLockedPackages(repo: Repo): readonly LockedPackage[] | undefined {
  return readLockfile(repo)?.packages;
}

/** Splits a bun.lock key such as `ink/@scope/name` into package names. */
export function keyToNames(key: string): string[] {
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
