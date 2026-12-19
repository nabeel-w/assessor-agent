import { describe, expect, test } from "bun:test";
import { APPROVED_MANIFEST, APPROVED_VERSIONS } from "#src/approved.ts";
import { checkApprovedDeps } from "#src/checks/approved-deps.ts";
import { memoryRepo } from "#src/repo.ts";
import { cleanFiles, repoWith, rulesOf } from "./support.ts";

const rootWith = (patch: Record<string, unknown>) =>
  JSON.stringify({ name: "fixture", ...APPROVED_MANIFEST, ...patch });

describe("check:approved-deps", () => {
  test("passes on a clean repo", () => {
    expect(checkApprovedDeps(memoryRepo(cleanFiles())).violations).toEqual([]);
  });

  test("fails on a range instead of an exact version", () => {
    const report = checkApprovedDeps(
      repoWith({
        "packages/parse/package.json": JSON.stringify({ dependencies: { unpdf: "^3.1.0" } }),
      }),
    );
    expect(rulesOf(report)).toEqual(["approved-deps/version"]);
    expect(report.violations[0]?.file).toBe("packages/parse/package.json");
  });

  test("fails on a dependency that is not approved, in any workspace folder", () => {
    const report = checkApprovedDeps(
      repoWith({
        "tools/extra/package.json": JSON.stringify({ devDependencies: { "left-pad": "1.3.0" } }),
      }),
    );
    expect(rulesOf(report)).toEqual(["approved-deps/unapproved"]);
  });

  test("fails on an @aa dependency that is not a workspace:* reference", () => {
    const report = checkApprovedDeps(
      repoWith({
        "packages/crypto/package.json": JSON.stringify({ dependencies: { "@aa/core": "0.0.0" } }),
      }),
    );
    expect(rulesOf(report)).toEqual(["approved-deps/workspace"]);
  });

  test("fails when the root does not hold exactly the approved list", () => {
    const withoutZod = Object.fromEntries(
      Object.entries(APPROVED_MANIFEST.dependencies).filter(([name]) => name !== "zod"),
    );
    const report = checkApprovedDeps(
      repoWith({
        "package.json": rootWith({
          dependencies: withoutZod,
          engines: { bun: ">=1.3.0" },
        }),
      }),
    );
    expect(rulesOf(report)).toEqual(["approved-deps/root", "approved-deps/root"]);
    expect(report.violations.map((v) => v.message).join(" ")).toContain("dependencies");
    expect(report.violations.map((v) => v.message).join(" ")).toContain("engines");
  });

  test.each([
    ["overrides", { zod: "4.0.0" }],
    ["resolutions", { zod: "4.0.0" }],
    ["patchedDependencies", { "zod@4.0.0": "patches/zod.patch" }],
  ])("fails when the root holds %s", (field, value) => {
    const report = checkApprovedDeps(repoWith({ "package.json": rootWith({ [field]: value }) }));
    expect(rulesOf(report)).toEqual(["approved-deps/resolution"]);
    expect(report.violations[0]?.message).toContain(field);
  });

  test("fails when a workspace package.json holds overrides", () => {
    const files = cleanFiles();
    const path = "packages/core/package.json";
    const manifest = JSON.parse(files[path] as string) as Record<string, unknown>;
    files[path] = JSON.stringify({ ...manifest, overrides: { zod: "4.0.0" } });
    expect(rulesOf(checkApprovedDeps(memoryRepo(files)))).toEqual(["approved-deps/resolution"]);
  });

  test("fails when @commander-js/extra-typings does not match commander", () => {
    const report = checkApprovedDeps(
      repoWith({
        "apps/cli/package.json": JSON.stringify({
          dependencies: { commander: "15.1.0", "@commander-js/extra-typings": "15.0.0" },
        }),
      }),
    );
    expect(rulesOf(report)).toEqual(["approved-deps/commander-typings", "approved-deps/version"]);
  });

  test("fails when bun.lock is missing or a package.json is not JSON", () => {
    const files = cleanFiles();
    delete files["bun.lock"];
    files["packages/ui/package.json"] = "{ not json";
    expect(rulesOf(checkApprovedDeps(memoryRepo(files)))).toEqual([
      "approved-deps/invalid",
      "approved-deps/lockfile",
    ]);
  });

  test("the approved list pins commander and its typings to the same version", () => {
    expect(APPROVED_VERSIONS.get("@commander-js/extra-typings")).toBe(
      APPROVED_VERSIONS.get("commander"),
    );
  });
});
