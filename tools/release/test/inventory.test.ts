import { describe, expect, test } from "bun:test";
import { parseLockfile } from "@aa/tools-checks/lockfile";
import { readInventory } from "#src/inventory.ts";
import { isShippedWorkspace, runtimeClosure } from "#src/lock-graph.ts";
import { fixtureRepo, lockText } from "./support.ts";

describe("runtimeClosure", () => {
  test("follows run-time dependencies of the shipped workspaces only", () => {
    const lock = parseLockfile(lockText());
    expect(lock).toBeDefined();
    if (lock === undefined) return;
    expect([...runtimeClosure(lock)].sort()).toEqual([
      "@aa/core/zed",
      "alpha",
      "alpha/beta",
      "alpha/dup",
      "gamma",
      "ocr",
    ]);
  });

  test("ships the root and product workspaces, not tools", () => {
    expect(isShippedWorkspace("")).toBe(true);
    expect(isShippedWorkspace("packages/core")).toBe(true);
    expect(isShippedWorkspace("apps/cli")).toBe(true);
    expect(isShippedWorkspace("tools/release")).toBe(false);
  });
});

describe("readInventory", () => {
  test("lists each package version once with its licence and use", () => {
    const rows = readInventory(fixtureRepo())?.map(
      (p) => `${p.name}@${p.version} ${p.shipped ? "shipped" : "dev"} ${p.licence} ${p.allowed}`,
    );
    expect(rows).toEqual([
      "@scope/lint-native@3.0.0 dev undefined false",
      "alpha@1.0.0 shipped MIT true",
      "beta@1.0.0 dev ISC true",
      "beta@2.0.0 shipped Apache-2.0 true",
      "dup@1.0.0 shipped MIT true",
      "gamma@1.0.0 shipped (MIT OR GPL-3.0-only) true",
      "lint@3.0.0 dev MIT true",
      "maybe@1.0.0 dev MIT true",
      "ocr@2.0.0 shipped Apache-2.0 true",
      "toolonly@1.0.0 dev undefined false",
      "zed@1.0.0 shipped GPL-3.0-only false",
    ]);
  });

  test("marks platform-specific packages for other hosts as not installed", () => {
    const native = readInventory(fixtureRepo())?.find((p) => p.name === "@scope/lint-native");
    expect(native?.installed).toBe(false);
  });

  test("is undefined without a bun.lock", () => {
    expect(
      readInventory({ readText: () => undefined, listDir: () => [], isDir: () => false }),
    ).toBe(undefined);
  });
});
