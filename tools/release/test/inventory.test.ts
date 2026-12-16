import { describe, expect, test } from "bun:test";
import { parseLockfile } from "@aa/tools-checks/lockfile";
import { readInventory } from "#src/inventory.ts";
import { isShippedWorkspace, lockGraph, runtimeClosure } from "#src/lock-graph.ts";
import { fixtureRepo, lockText } from "./support.ts";

describe("runtimeClosure", () => {
  test("follows run-time dependencies of the shipped workspaces only", () => {
    const lock = parseLockfile(lockText());
    expect(lock).toBeDefined();
    if (lock === undefined) return;
    expect([...runtimeClosure(lockGraph(lock))].sort()).toEqual([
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
    const rows = readInventory(fixtureRepo())?.packages.map(
      (p) => `${p.name}@${p.version} ${p.shipped ? "shipped" : "dev"} ${p.licence} ${p.verdict}`,
    );
    expect(rows).toEqual([
      "@scope/lint-native@3.0.0 dev undefined other-platform",
      "alpha@1.0.0 shipped MIT allowed",
      "beta@1.0.0 dev ISC allowed",
      "beta@2.0.0 shipped Apache-2.0 allowed",
      "dup@1.0.0 shipped MIT allowed",
      "gamma@1.0.0 shipped (MIT OR GPL-3.0-only) allowed",
      "lint@3.0.0 dev MIT allowed",
      "maybe@1.0.0 dev MIT allowed",
      "ocr@2.0.0 shipped Apache-2.0 allowed",
      "toolonly@1.0.0 dev undefined not-allowed",
      "zed@1.0.0 shipped GPL-3.0-only not-allowed",
    ]);
  });

  test("records the resolved dependency graph and the product's direct packages", () => {
    const inventory = readInventory(fixtureRepo());
    const ids = (list: readonly { name: string; version: string }[] | undefined) =>
      list?.map((p) => `${p.name}@${p.version}`);
    const of = (name: string, version: string) =>
      inventory?.packages.find((p) => p.name === name && p.version === version);
    expect(ids(inventory?.direct)).toEqual(["alpha@1.0.0", "ocr@2.0.0", "zed@1.0.0"]);
    expect(ids(of("alpha", "1.0.0")?.dependsOn)).toEqual([
      "beta@2.0.0",
      "dup@1.0.0",
      "gamma@1.0.0",
    ]);
    expect(ids(of("lint", "3.0.0")?.dependsOn)).toEqual(["beta@1.0.0", "dup@1.0.0"]);
    expect(of("dup", "1.0.0")?.dependsOn).toEqual([]);
  });

  test("marks platform-specific packages for other hosts as not installed", () => {
    const native = readInventory(fixtureRepo())?.packages.find(
      (p) => p.name === "@scope/lint-native",
    );
    expect(native?.verdict).toBe("other-platform");
  });

  test("is undefined without a bun.lock", () => {
    expect(
      readInventory({
        readText: () => undefined,
        readBytes: () => undefined,
        listDir: () => [],
        isDir: () => false,
      }),
    ).toBe(undefined);
  });
});
