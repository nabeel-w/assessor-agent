import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import {
  BUMPS,
  bumpVersion,
  changelogFile,
  isVersionedChangelog,
  NEXT_CHANGELOG,
  parseChangelog,
  type ReleasePr,
  releasePrProblems,
} from "#src/changelog.ts";

const file = (bump: string, notes = "### Added\n\n- A thing") =>
  `---\nbump: ${bump}\n---\n\n${notes}\n`;

describe("parseChangelog", () => {
  test.each(BUMPS)("reads bump %s and the notes", (bump) => {
    expect(parseChangelog(file(bump))).toEqual({
      ok: true,
      value: { bump, notes: "### Added\n\n- A thing" },
    });
  });

  test("accepts CRLF line endings", () => {
    expect(parseChangelog("---\r\nbump: minor\r\n---\r\nNotes\r\n").ok).toBe(true);
  });

  test.each([
    ["no front matter", "bump: minor\n\nNotes"],
    ["no bump", "---\ntitle: x\n---\nNotes"],
    ["an unknown bump", file("feature")],
    ["no notes", file("minor", "   ")],
    ["empty", ""],
  ])("refuses a file with %s", (_, text) => {
    expect(parseChangelog(text).ok).toBe(false);
  });
});

describe("bumpVersion", () => {
  test.each([
    ["0.1.0", "major", "1.0.0"],
    ["0.1.0", "minor", "0.2.0"],
    ["0.1.0", "patch", "0.1.1"],
    ["1.9.9", "minor", "1.10.0"],
    ["2.3.4", "major", "3.0.0"],
  ] as const)("%s with a %s bump is %s", (version, bump, next) => {
    expect(bumpVersion(version, bump)).toEqual({ ok: true, value: next });
  });

  test.each(["1.2.3-rc.1", "1.2", "v1.2.3", ""])("refuses %j", (version) => {
    expect(bumpVersion(version, "patch").ok).toBe(false);
  });

  test("always moves the version forward and resets the lower parts", () => {
    const part = fc.integer({ min: 0, max: 10_000 });
    fc.assert(
      fc.property(part, part, part, fc.constantFrom(...BUMPS), (major, minor, patch, bump) => {
        const next = bumpVersion(`${major}.${minor}.${patch}`, bump);
        if (!next.ok) return false;
        const [a, b, c] = next.value.split(".").map(Number);
        if (bump === "major") return a === major + 1 && b === 0 && c === 0;
        if (bump === "minor") return a === major && b === minor + 1 && c === 0;
        return a === major && b === minor && c === patch + 1;
      }),
    );
  });
});

describe("changelog file names", () => {
  test("a version's file is changelog/v<version>.md", () => {
    expect(changelogFile("0.2.0")).toBe("changelog/v0.2.0.md");
    expect(isVersionedChangelog("changelog/v0.2.0.md")).toBe(true);
  });

  test.each([NEXT_CHANGELOG, "changelog/README.md", "changelog/v0.2.md", "docs/v0.2.0.md"])(
    "%s is not a versioned changelog",
    (path) => {
      expect(isVersionedChangelog(path)).toBe(false);
    },
  );
});

describe("releasePrProblems", () => {
  const pr = (over: Partial<ReleasePr> = {}, files: Record<string, string> = {}): ReleasePr => ({
    baseVersion: "0.1.0",
    headVersion: "0.2.0",
    addedChangelogs: ["changelog/v0.2.0.md"],
    readHead: (path) => ({ "changelog/v0.2.0.md": file("minor"), ...files })[path],
    tagExists: () => false,
    ...over,
  });

  test("a minor release with its changelog file passes", () => {
    expect(releasePrProblems(pr())).toEqual([]);
  });

  test("a patch release passes when the file asks for a patch", () => {
    const patch = pr(
      { headVersion: "0.1.1", addedChangelogs: ["changelog/v0.1.1.md"] },
      { "changelog/v0.1.1.md": file("patch") },
    );
    expect(releasePrProblems(patch)).toEqual([]);
  });

  test("fails with no changelog file", () => {
    const [problem] = releasePrProblems(pr({ addedChangelogs: [] }));
    expect(problem).toContain("found none");
  });

  test("fails while changelog/next.md is unprepared", () => {
    const [problem] = releasePrProblems(pr({}, { [NEXT_CHANGELOG]: file("minor") }));
    expect(problem).toContain("bun run release prepare");
  });

  test("fails with two changelog files", () => {
    const added = ["changelog/v0.2.0.md", "changelog/v0.3.0.md"];
    expect(releasePrProblems(pr({ addedChangelogs: added }))).toHaveLength(1);
  });

  test("fails when the file is named for another version", () => {
    expect(releasePrProblems(pr({ addedChangelogs: ["changelog/v0.3.0.md"] }))).toHaveLength(1);
  });

  test("fails when the bump and the version disagree", () => {
    const [problem] = releasePrProblems(pr({}, { "changelog/v0.2.0.md": file("major") }));
    expect(problem).toContain("takes main's 0.1.0 to 1.0.0");
  });

  test("fails when the version was not bumped", () => {
    const same = pr(
      { headVersion: "0.1.0", addedChangelogs: ["changelog/v0.1.0.md"] },
      { "changelog/v0.1.0.md": file("minor") },
    );
    expect(releasePrProblems(same)).toHaveLength(1);
  });

  test("fails when the tag exists", () => {
    const [problem] = releasePrProblems(pr({ tagExists: (tag) => tag === "v0.2.0" }));
    expect(problem).toContain("already exists");
  });

  test("fails on an invalid changelog file", () => {
    const [problem] = releasePrProblems(pr({}, { "changelog/v0.2.0.md": "Notes only" }));
    expect(problem).toContain("front matter");
  });

  test("ignores other files added under changelog/", () => {
    const added = ["changelog/v0.2.0.md", "changelog/README.md"];
    expect(releasePrProblems(pr({ addedChangelogs: added }))).toEqual([]);
  });
});
