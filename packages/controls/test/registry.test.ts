import { describe, expect, test } from "bun:test";
import { bundledVersions, listControls, selectVersion } from "#src/index.ts";
import { fixtureAssets, fixtureTexts, memoryAssets } from "./support.ts";

describe("selectVersion (pinning per engagement)", () => {
  const available = ["2000.01", "2000.06"];

  test("a pinned release is used exactly", () => {
    expect(selectVersion(available, "2000.01")).toEqual({ ok: true, value: "2000.01" });
  });

  test("a pinned release that is not bundled is refused, never replaced", () => {
    const result = selectVersion(available, "2001.01");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("USER_NOT_FOUND");
  });

  test("with no pin, the newest bundled release is chosen", () => {
    expect(selectVersion(available, undefined)).toEqual({ ok: true, value: "2000.06" });
  });

  test("with nothing bundled, it is a packaging fault (internal error), not a user error", () => {
    const result = selectVersion([], undefined);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("INTERNAL_IO");
  });

  test("a pin with nothing bundled is still the user's pin that this build lacks", () => {
    const result = selectVersion([], "2000.01");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("USER_NOT_FOUND");
  });
});

describe("bundledVersions", () => {
  test("finds each folder with a manifest, oldest first", () => {
    expect(bundledVersions(fixtureAssets("2000.06", "2000.01"))).toEqual({
      ok: true,
      value: ["2000.01", "2000.06"],
    });
  });

  test("an empty bundle has no releases", () => {
    expect(bundledVersions(memoryAssets({}))).toEqual({ ok: true, value: [] });
  });

  test("a snapshot folder that is not a version is a packaging fault", () => {
    const result = bundledVersions(memoryAssets({ "ism/latest/snapshot.json": "{}" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("INTERNAL_PARSE_FAILED");
  });
});

describe("a newer snapshot can be added without code changes", () => {
  const count = (result: ReturnType<typeof listControls>) =>
    result.ok ? [result.value.ismVersion, result.value.controls.length] : result.error.code;

  test("adding the 2000.06 files to the bundle makes it the default release", () => {
    expect(count(listControls(fixtureAssets("2000.01"), { classification: "P" }))).toEqual([
      "2000.01",
      5,
    ]);
    const both = fixtureAssets("2000.01", "2000.06");
    expect(count(listControls(both, { classification: "P" }))).toEqual(["2000.06", 6]);
  });

  test("an engagement pinned to the older release keeps it after the newer one is added", () => {
    const both = memoryAssets(fixtureTexts("2000.01", "2000.06"));
    expect(count(listControls(both, { classification: "P", pinned: "2000.01" }))).toEqual([
      "2000.01",
      5,
    ]);
  });

  test("the newer release's changes come through as data", () => {
    const result = listControls(fixtureAssets("2000.06"), { classification: "NC" });
    if (!result.ok) throw new Error(result.error.message);
    const ids = result.value.controls.map((c) => c.ismId);
    expect(ids).toEqual(["ISM-9001", "ISM-9002", "ISM-9007", "ISM-9009"]);
    expect(result.value.controls.find((c) => c.ismId === "ISM-9002")?.revision).toBe(3);
  });
});
