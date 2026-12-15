import { readJson } from "#src/json.ts";
import { ALLOWED_LICENCES, LICENCE_OVERRIDES } from "#src/licences.ts";
import {
  installedManifestPath,
  LOCKFILE,
  type LockedPackage,
  readLockedPackages,
} from "#src/lockfile.ts";
import type { Repo } from "#src/repo.ts";
import { satisfies } from "#src/spdx.ts";
import type { CheckReport, Violation } from "#src/types.ts";

const typeOf = (entry: unknown): string | undefined => {
  if (typeof entry === "string") return entry;
  if (
    typeof entry === "object" &&
    entry !== null &&
    "type" in entry &&
    typeof entry.type === "string"
  ) {
    return entry.type;
  }
  return undefined;
};

/** The licence a package.json declares, as an SPDX expression; legacy `licenses` arrays are ORed. */
export function declaredLicence(manifest: unknown): string | undefined {
  if (typeof manifest !== "object" || manifest === null) return undefined;
  if ("license" in manifest) return typeOf(manifest.license);
  if ("licenses" in manifest && Array.isArray(manifest.licenses)) {
    const types = manifest.licenses.map(typeOf);
    if (types.length === 0 || types.some((t) => t === undefined)) return undefined;
    return types.join(" OR ");
  }
  return undefined;
}

/** The licence to evaluate: the declared one, or its reviewed override. */
function effectiveLicence(pkg: LockedPackage, declared: string | undefined): string | undefined {
  const override = LICENCE_OVERRIDES.get(`${pkg.name}@${pkg.version}`);
  return override !== undefined && override.declared === declared ? override.spdx : declared;
}

function formatSummary(
  counts: ReadonlyMap<string, number>,
  checked: number,
  skipped: number,
): string {
  const byLicence = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([licence, count]) => `  ${licence}: ${count}`);
  return [
    `${checked} installed packages checked, ${skipped} platform-specific packages not installed here`,
    ...byLicence,
  ].join("\n");
}

/** check:licence — every package installed from bun.lock has an allowed licence. */
export function checkLicence(repo: Repo): CheckReport {
  const locked = readLockedPackages(repo);
  if (locked === undefined) {
    const message = "bun.lock is missing or cannot be parsed";
    return { violations: [{ file: LOCKFILE, line: 0, rule: "licence/lockfile", message }] };
  }
  const violations: Violation[] = [];
  const counts = new Map<string, number>();
  let skipped = 0;
  for (const pkg of locked) {
    const id = `${pkg.name}@${pkg.version}`;
    const path = installedManifestPath(repo, pkg);
    if (path === undefined) {
      if (pkg.platformSpecific) skipped++;
      else {
        const message = `${id} is in bun.lock but not installed; run bun install --frozen-lockfile`;
        violations.push({ file: LOCKFILE, line: 0, rule: "licence/not-installed", message });
      }
      continue;
    }
    const licence = effectiveLicence(pkg, declaredLicence(readJson(repo, path)));
    counts.set(licence ?? "(none)", (counts.get(licence ?? "(none)") ?? 0) + 1);
    if (licence === undefined || !satisfies(licence, ALLOWED_LICENCES)) {
      violations.push({
        file: path,
        line: 0,
        rule: "licence/not-allowed",
        message: `${id} is licensed "${licence ?? "(none)"}", which is not on the allow-list`,
      });
    }
  }
  return { violations, summary: formatSummary(counts, locked.length - skipped, skipped) };
}
