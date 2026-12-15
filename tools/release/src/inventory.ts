import { installedLicence } from "@aa/tools-checks/licence";
import { type LockedPackage, readLockfile } from "@aa/tools-checks/lockfile";
import type { Repo } from "@aa/tools-checks/repo";
import { runtimeClosure } from "#src/lock-graph.ts";
import { byCodeUnit } from "#src/order.ts";

/** One third-party package version in the release: what the SBOM and licence report list. */
export interface PackageRecord {
  readonly name: string;
  readonly version: string;
  /** Tarball integrity from bun.lock (`sha512-...`), or "". */
  readonly integrity: string;
  /** True if it is in the run-time closure of the shipped workspaces. */
  readonly shipped: boolean;
  /** False for a platform-specific package that is not installed on this host. */
  readonly installed: boolean;
  /** SPDX expression from the installed package.json (or its reviewed override). */
  readonly licence: string | undefined;
  /** True if `licence` satisfies the licence gate of tools/checks. */
  readonly allowed: boolean;
}

function record(repo: Repo, pkg: LockedPackage, shipped: boolean): PackageRecord {
  const found = installedLicence(repo, pkg);
  return {
    name: pkg.name,
    version: pkg.version,
    integrity: pkg.integrity,
    shipped,
    installed: found !== undefined,
    licence: found?.licence,
    allowed: found?.allowed ?? false,
  };
}

/**
 * Every third-party package version in bun.lock, once each, sorted by name and version; a
 * version bun.lock holds at several install paths is shipped if any copy is. Undefined if
 * bun.lock is missing or cannot be parsed.
 */
export function readInventory(repo: Repo): PackageRecord[] | undefined {
  const lock = readLockfile(repo);
  if (lock === undefined) return undefined;
  const shipped = runtimeClosure(lock);
  const byId = new Map<string, PackageRecord>();
  for (const pkg of lock.packages) {
    const id = `${pkg.name}@${pkg.version}`;
    const next = record(repo, pkg, shipped.has(pkg.key));
    const seen = byId.get(id);
    byId.set(id, seen === undefined ? next : { ...seen, shipped: seen.shipped || next.shipped });
  }
  return [...byId.values()].sort(
    (a, b) => byCodeUnit(a.name, b.name) || byCodeUnit(a.version, b.version),
  );
}
