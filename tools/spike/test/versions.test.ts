import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..", "..");
const read = (file: string): string => readFileSync(join(ROOT, file), "utf8");

// Package decisions: "The @commander-js/extra-typings version must match commander's; check it in
// Phase 0." Checked against both the pinned manifest and what the lockfile resolves.
describe("commander and @commander-js/extra-typings", () => {
  test("are pinned to the same version in package.json", () => {
    const { dependencies } = JSON.parse(read("package.json")) as {
      dependencies: Record<string, string>;
    };
    expect(dependencies["@commander-js/extra-typings"]).toBe(dependencies.commander);
  });

  test("resolve to the same version in bun.lock", () => {
    const lock = read("bun.lock");
    const resolved = (name: string): string | undefined =>
      lock.match(new RegExp(`"${name}": \\["${name}@([0-9.]+)"`))?.[1];
    expect(resolved("commander")).toBeDefined();
    expect(resolved("@commander-js/extra-typings")).toBe(resolved("commander"));
  });
});
