import { APPROVED_FIELDS, APPROVED_MANIFEST, APPROVED_VERSIONS } from "#src/approved.ts";
import { LOCKFILE } from "#src/lockfile.ts";
import {
  type DependencyEntry,
  dependencyEntries,
  listManifests,
  type Manifest,
  stringMap,
} from "#src/manifests.ts";
import type { Repo } from "#src/repo.ts";
import type { CheckReport, Violation } from "#src/types.ts";

const COMMANDER = "commander";
const COMMANDER_TYPINGS = "@commander-js/extra-typings";
const WORKSPACE_REF = "workspace:*";

/**
 * Fields that change what an install resolves or patch what it unpacks, past every pinned
 * version: Bun reads `overrides` and `resolutions` from the root, and `patchedDependencies`
 * rewrites a package's files. None may appear in any package.json.
 */
const RESOLUTION_FIELDS = ["overrides", "resolutions", "patchedDependencies"] as const;

const violation = (file: string, rule: string, message: string): Violation => ({
  file,
  line: 0,
  rule,
  message,
});

function entryViolation(path: string, entry: DependencyEntry): Violation | undefined {
  const where = `${entry.field}.${entry.name}`;
  if (entry.name.startsWith("@aa/")) {
    return entry.version === WORKSPACE_REF
      ? undefined
      : violation(path, "approved-deps/workspace", `${where} must be "${WORKSPACE_REF}"`);
  }
  const approved = APPROVED_VERSIONS.get(entry.name);
  if (approved === undefined) {
    return violation(path, "approved-deps/unapproved", `${where} is not on the approved list`);
  }
  if (entry.version !== approved) {
    return violation(
      path,
      "approved-deps/version",
      `${where} is "${entry.version}"; the approved version is exactly "${approved}"`,
    );
  }
  return undefined;
}

function sameMap(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

function rootViolations(root: Manifest): Violation[] {
  const out: Violation[] = [];
  for (const field of [...APPROVED_FIELDS, "engines"] as const) {
    if (!sameMap(stringMap(root, field), APPROVED_MANIFEST[field])) {
      out.push(
        violation(root.path, "approved-deps/root", `${field} must equal the approved list exactly`),
      );
    }
  }
  return out;
}

function commanderViolations(manifest: Manifest): Violation[] {
  const entries = dependencyEntries(manifest);
  const version = (name: string) => entries.find((e) => e.name === name)?.version;
  const commander = version(COMMANDER);
  const typings = version(COMMANDER_TYPINGS);
  if (commander === undefined && typings === undefined) return [];
  if (commander === typings) return [];
  return [
    violation(
      manifest.path,
      "approved-deps/commander-typings",
      `${COMMANDER_TYPINGS} (${typings ?? "missing"}) must match ${COMMANDER} (${commander ?? "missing"})`,
    ),
  ];
}

/** check:approved-deps — every dependency is approved, pinned exactly, and bun.lock is committed. */
export function checkApprovedDeps(repo: Repo): CheckReport {
  const manifests = listManifests(repo);
  const violations: Violation[] = [];
  for (const manifest of manifests) {
    if (manifest.data === null) {
      violations.push(
        violation(manifest.path, "approved-deps/invalid", "missing or not a JSON object"),
      );
      continue;
    }
    for (const entry of dependencyEntries(manifest)) {
      const found = entryViolation(manifest.path, entry);
      if (found) violations.push(found);
    }
    violations.push(...commanderViolations(manifest));
    for (const field of RESOLUTION_FIELDS) {
      if (field in manifest.data) {
        violations.push(
          violation(
            manifest.path,
            "approved-deps/resolution",
            `${field} is not allowed: it changes what an install resolves past the approved versions`,
          ),
        );
      }
    }
  }
  const root = manifests.find((m) => m.path === "package.json");
  if (root?.data) violations.push(...rootViolations(root));
  if (repo.readText(LOCKFILE) === undefined) {
    violations.push(violation(LOCKFILE, "approved-deps/lockfile", "bun.lock must be committed"));
  }
  return { violations, summary: `${manifests.length} package.json files checked` };
}
