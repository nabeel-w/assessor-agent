/**
 * The changelog file of a release (docs/release.md, Cutting a release). Each release from
 * `staging` to `main` adds one file, `changelog/v<version>.md`, whose front matter names the bump
 * and whose body is the release notes. The bump is the file's to decide; the version in the CLI's
 * package.json must agree with it, and the publish workflow tags and releases that version.
 */

/** Where the changelog files live, relative to the repo root. */
export const CHANGELOG_DIR = "changelog";

/** The file a release starts from, before `release prepare` names it for its version. */
export const NEXT_CHANGELOG = `${CHANGELOG_DIR}/next.md`;

export const BUMPS = ["major", "minor", "patch"] as const;
export type Bump = (typeof BUMPS)[number];

export interface Changelog {
  readonly bump: Bump;
  /** The release notes: the file's body, without the front matter. */
  readonly notes: string;
}

export type Parsed<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const BUMP_LINE = /^bump:\s*(\S+)\s*$/m;
const PLAIN_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

const isBump = (value: string): value is Bump => (BUMPS as readonly string[]).includes(value);

/** The changelog file for a version: `changelog/v1.2.3.md`. */
export const changelogFile = (version: string): string => `${CHANGELOG_DIR}/v${version}.md`;

/** True for a released changelog file (`changelog/v<x.y.z>.md`), not next.md or the README. */
export const isVersionedChangelog = (path: string): boolean =>
  /^changelog\/v\d+\.\d+\.\d+\.md$/.test(path);

/** Reads a changelog file: front matter with `bump: major|minor|patch`, then non-empty notes. */
export function parseChangelog(text: string): Parsed<Changelog> {
  const match = FRONT_MATTER.exec(text);
  if (match === null) {
    return { ok: false, message: "has no front matter: start it with ---, bump: <bump>, ---" };
  }
  const bump = BUMP_LINE.exec(match[1] ?? "")?.[1];
  if (bump === undefined || !isBump(bump)) {
    return { ok: false, message: `needs "bump: ${BUMPS.join("|")}" in its front matter` };
  }
  const notes = (match[2] ?? "").trim();
  if (notes === "") return { ok: false, message: "has no release notes under the front matter" };
  return { ok: true, value: { bump, notes } };
}

/**
 * The next version after `version`. Only a plain `major.minor.patch` can be bumped: a
 * pre-release version is set by hand. A major from 0.x goes to 1.0.0.
 */
export function bumpVersion(version: string, bump: Bump): Parsed<string> {
  const match = PLAIN_VERSION.exec(version);
  if (match === null) {
    return { ok: false, message: `"${version}" is not a plain major.minor.patch version` };
  }
  const [major, minor, patch] = [match[1], match[2], match[3]].map(Number) as [
    number,
    number,
    number,
  ];
  const next =
    bump === "major"
      ? `${major + 1}.0.0`
      : bump === "minor"
        ? `${major}.${minor + 1}.0`
        : `${major}.${minor}.${patch + 1}`;
  return { ok: true, value: next };
}

/** What a release pull request into `main` changes, as the check sees it. */
export interface ReleasePr {
  /** The CLI's version on `main`. */
  readonly baseVersion: string;
  /** The CLI's version in the pull request. */
  readonly headVersion: string;
  /** The files the pull request adds under changelog/. */
  readonly addedChangelogs: readonly string[];
  /** The text of a file in the pull request, or undefined if it has none. */
  readonly readHead: (path: string) => string | undefined;
  /** True when the tag already exists. */
  readonly tagExists: (tag: string) => boolean;
}

const PREPARE = "run `bun run release prepare` on staging";

/**
 * Every reason a pull request into `main` is not a valid release, or none. It must add exactly
 * one versioned changelog file, for the pull request's version, whose bump takes `main`'s version
 * to that version, and the version's tag must not exist yet.
 */
export function releasePrProblems(pr: ReleasePr): string[] {
  if (pr.readHead(NEXT_CHANGELOG) !== undefined) {
    return [`${NEXT_CHANGELOG} is still there: ${PREPARE} to name it for its version`];
  }
  const added = pr.addedChangelogs.filter(isVersionedChangelog);
  const expected = changelogFile(pr.headVersion);
  if (added.length !== 1 || added[0] !== expected) {
    const found = added.length === 0 ? "none" : added.join(", ");
    return [
      `a release into main adds exactly one changelog file, ${expected}; found ${found}. Write ${NEXT_CHANGELOG} and ${PREPARE}`,
    ];
  }
  const parsed = parseChangelog(pr.readHead(expected) ?? "");
  if (!parsed.ok) return [`${expected} ${parsed.message}`];
  const problems: string[] = [];
  const next = bumpVersion(pr.baseVersion, parsed.value.bump);
  if (!next.ok) problems.push(`main's version ${next.message}`);
  else if (next.value !== pr.headVersion) {
    problems.push(
      `${expected} asks for a ${parsed.value.bump} release, which takes main's ${pr.baseVersion} to ${next.value}, but the pull request's version is ${pr.headVersion}`,
    );
  }
  if (pr.tagExists(`v${pr.headVersion}`)) {
    problems.push(`tag v${pr.headVersion} already exists: this version has been released`);
  }
  return problems;
}
