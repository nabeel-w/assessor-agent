import { type GateVerdict, gateVerdict, installedLicence } from "@aa/tools-checks/licence";
import { type LockedPackage, readLockfile } from "@aa/tools-checks/lockfile";
import type { Repo } from "@aa/tools-checks/repo";
import { lockGraph, runtimeClosure } from "#src/lock-graph.ts";
import { byCodeUnit } from "#src/order.ts";

/** A third-party package version: the identity the SBOM and licence report use. */
export interface PackageId {
  readonly name: string;
  readonly version: string;
}

/** One third-party package version in the release: what the SBOM and licence report list. */
export interface PackageRecord extends PackageId {
  /** Tarball integrity from bun.lock (`sha512-...`), or "". */
  readonly integrity: string;
  /** True if it is in the run-time closure of the shipped workspaces. */
  readonly shipped: boolean;
  /** Path of the installed package.json in the repo, or undefined if it is not installed. */
  readonly manifest: string | undefined;
  /** SPDX expression from the installed package.json (or its reviewed override). */
  readonly licence: string | undefined;
  /** The verdict of the tools/checks licence gate on this package. */
  readonly verdict: GateVerdict;
  /** The package versions it requires at run time, sorted. */
  readonly dependsOn: readonly PackageId[];
}

/** Every third-party package version in bun.lock and the ones the product needs directly. */
export interface Inventory {
  /** Each package version once, sorted by name and version. */
  readonly packages: readonly PackageRecord[];
  /** The package versions the shipped workspaces depend on directly, sorted. */
  readonly direct: readonly PackageId[];
}

const idOf = (pkg: PackageId) => `${pkg.name}@${pkg.version}`;
const byId = (a: PackageId, b: PackageId) =>
  byCodeUnit(a.name, b.name) || byCodeUnit(a.version, b.version);

/** Distinct package versions, sorted. */
function distinct(ids: Iterable<PackageId>): PackageId[] {
  const unique = new Map<string, PackageId>();
  for (const id of ids) unique.set(idOf(id), { name: id.name, version: id.version });
  return [...unique.values()].sort(byId);
}

/** The record of the first copy of a package version found in bun.lock. */
function first(repo: Repo, pkg: LockedPackage): PackageRecord {
  const found = installedLicence(repo, pkg);
  return {
    name: pkg.name,
    version: pkg.version,
    integrity: pkg.integrity,
    shipped: false,
    manifest: found?.path,
    licence: found?.licence,
    verdict: gateVerdict(pkg, found),
    dependsOn: [],
  };
}

/**
 * Every third-party package version in bun.lock, once each; a version bun.lock holds at several
 * install paths is shipped if any copy is, and depends on what any copy depends on. Undefined if
 * bun.lock is missing or cannot be parsed.
 */
export function readInventory(repo: Repo): Inventory | undefined {
  const lock = readLockfile(repo);
  if (lock === undefined) return undefined;
  const graph = lockGraph(lock);
  const shipped = runtimeClosure(graph);
  const byKey = new Map<string, LockedPackage>(lock.packages.map((pkg) => [pkg.key, pkg]));
  const idsOf = (keys: readonly string[]) => keys.flatMap((key) => byKey.get(key) ?? []);
  const records = new Map<string, PackageRecord>();
  for (const pkg of lock.packages) {
    const seen = records.get(idOf(pkg)) ?? first(repo, pkg);
    records.set(idOf(pkg), {
      ...seen,
      shipped: seen.shipped || shipped.has(pkg.key),
      dependsOn: distinct([...seen.dependsOn, ...idsOf(graph.edges.get(pkg.key) ?? [])]),
    });
  }
  return { packages: [...records.values()].sort(byId), direct: distinct(idsOf(graph.roots)) };
}
