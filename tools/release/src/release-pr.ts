import { renameSync, writeFileSync } from "node:fs";
import {
  bumpVersion,
  changelogFile,
  NEXT_CHANGELOG,
  type Parsed,
  parseChangelog,
  releasePrProblems,
} from "#src/changelog.ts";
import { fromRoot, ReleaseError, readProduct, repo } from "#src/context.ts";
import { revision } from "#src/git.ts";
import { manifestVersion, VERSION_MANIFEST } from "#src/version.ts";

/** The lockfile, which records each workspace's version too. */
export const LOCKFILE = "bun.lock";

const say = (line: string) => process.stdout.write(`${line}\n`);

/** Sets the top-level `version` of a package.json, keeping the rest of its text as it is. */
export function setManifestVersion(text: string, version: string): Parsed<string> {
  const next = text.replace(/^(\s*"version":\s*")[^"]*(")/m, `$1${version}$2`);
  return manifestVersion(next) === version
    ? { ok: true, value: next }
    : { ok: false, message: `${VERSION_MANIFEST} has no top-level version to set` };
}

/** Sets the CLI workspace's version in bun.lock (`"apps/cli": { "name", "version" }`). */
export function setLockVersion(text: string, version: string): Parsed<string> {
  const entry = /("apps\/cli": \{\s*"name": "@aa\/cli",\s*"version": ")[^"]*(")/;
  return entry.test(text)
    ? { ok: true, value: text.replace(entry, `$1${version}$2`) }
    : { ok: false, message: `${LOCKFILE} has no version for the apps/cli workspace` };
}

function must<T>(parsed: Parsed<T>, what: string): T {
  if (!parsed.ok) throw new ReleaseError(`${what} ${parsed.message}`);
  return parsed.value;
}

/**
 * Turns changelog/next.md into a release: bumps the CLI's version as its front matter asks (in
 * package.json and bun.lock) and renames it changelog/v<version>.md.
 */
export function prepare(): number {
  const text = repo.readText(NEXT_CHANGELOG);
  if (text === undefined) throw new ReleaseError(`no ${NEXT_CHANGELOG}: write it first`);
  const { bump } = must(parseChangelog(text), NEXT_CHANGELOG);
  const current = readProduct(undefined).version;
  const next = must(bumpVersion(current, bump), `${VERSION_MANIFEST}:`);
  const target = changelogFile(next);
  if (repo.readText(target) !== undefined) throw new ReleaseError(`${target} already exists`);
  const manifest = must(setManifestVersion(repo.readText(VERSION_MANIFEST) ?? "", next), "");
  const lock = must(setLockVersion(repo.readText(LOCKFILE) ?? "", next), "");
  writeFileSync(fromRoot(VERSION_MANIFEST), manifest);
  writeFileSync(fromRoot(LOCKFILE), lock);
  renameSync(fromRoot(NEXT_CHANGELOG), fromRoot(target));
  say(`${bump} release: ${current} -> ${next}; ${NEXT_CHANGELOG} is now ${target}`);
  return 0;
}

/** Checks the pull request at HEAD as a release into `base` (a ref such as origin/main). */
export function checkPr(base: string): number {
  const baseVersion = manifestVersion(revision.show(base, VERSION_MANIFEST) ?? "");
  if (baseVersion === undefined) throw new ReleaseError(`${base} has no ${VERSION_MANIFEST}`);
  const problems = releasePrProblems({
    baseVersion,
    headVersion: readProduct(undefined).version,
    addedChangelogs: revision.added(base, "changelog/"),
    readHead: (path) => repo.readText(path),
    tagExists: revision.tagExists,
  });
  for (const problem of problems) say(`not a release: ${problem}`);
  if (problems.length > 0) return 1;
  say(`release ${baseVersion} -> ${readProduct(undefined).version}: changelog ok`);
  return 0;
}

/** Prints the release notes of the CLI's version, from its changelog file. */
export function notes(): number {
  const path = changelogFile(readProduct(undefined).version);
  const text = repo.readText(path);
  if (text === undefined) throw new ReleaseError(`no ${path}`);
  say(must(parseChangelog(text), path).notes);
  return 0;
}
