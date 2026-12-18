import { describe, expect, test } from "bun:test";
import { repo } from "#src/context.ts";
import { LOCKFILE, setLockVersion, setManifestVersion } from "#src/release-pr.ts";
import { manifestVersion, VERSION_MANIFEST } from "#src/version.ts";

describe("setManifestVersion", () => {
  test("sets the version of the real manifest and changes nothing else", () => {
    const text = repo.readText(VERSION_MANIFEST) ?? "";
    const set = setManifestVersion(text, "9.8.7");
    if (!set.ok) throw new Error(set.message);
    expect(manifestVersion(set.value)).toBe("9.8.7");
    const changed = set.value.split("\n").filter((line, i) => line !== text.split("\n")[i]);
    expect(changed).toEqual(['  "version": "9.8.7",']);
  });

  test("refuses a manifest with no version", () => {
    expect(setManifestVersion('{ "name": "x" }', "1.0.0").ok).toBe(false);
  });
});

describe("setLockVersion", () => {
  test("sets the CLI workspace's version in the real lockfile only", () => {
    const text = repo.readText(LOCKFILE) ?? "";
    const set = setLockVersion(text, "9.8.7");
    if (!set.ok) throw new Error(set.message);
    const before = text.split("\n");
    const changed = set.value.split("\n").filter((line, i) => line !== before[i]);
    expect(changed).toEqual(['      "version": "9.8.7",']);
    expect(set.value).toContain('"name": "@aa/cli",\n      "version": "9.8.7"');
  });

  test("refuses a lockfile with no CLI workspace", () => {
    expect(setLockVersion('{ "workspaces": {} }', "1.0.0").ok).toBe(false);
  });
});
