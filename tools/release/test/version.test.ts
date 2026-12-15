import { describe, expect, test } from "bun:test";
import { BUN_VERSION_FILE, fromRoot, ReleaseError, runtimeVersion } from "#src/context.ts";
import { manifestVersion, releaseVersion } from "#src/version.ts";

describe("releaseVersion", () => {
  test("uses the package version without a tag", () => {
    expect(releaseVersion("1.2.3", undefined)).toEqual({ ok: true, version: "1.2.3" });
  });

  test("accepts the tag that names the package version", () => {
    expect(releaseVersion("1.2.3-rc.1", "v1.2.3-rc.1")).toEqual({
      ok: true,
      version: "1.2.3-rc.1",
    });
  });

  test.each([
    ["1.2.3", "v1.2.4"],
    ["1.2.3", "1.2.3"],
    ["1.2", undefined],
    ["", undefined],
  ])("refuses version %j with tag %j", (version, tag) => {
    expect(releaseVersion(version, tag).ok).toBe(false);
  });
});

describe("manifestVersion", () => {
  test("reads the version field", () => {
    expect(manifestVersion('{"name":"x","version":"0.1.0"}')).toBe("0.1.0");
  });

  test.each(["", "[]", '{"version":1}', "{}"])("is undefined for %j", (text) => {
    expect(manifestVersion(text)).toBeUndefined();
  });
});

describe("runtimeVersion", () => {
  test("is the running Bun when it is the pinned version", async () => {
    const pinned = (await Bun.file(fromRoot(BUN_VERSION_FILE)).text()).trim();
    expect(runtimeVersion(pinned)).toBe(pinned);
  });

  test("fails when the running Bun is not the pinned version", () => {
    expect(() => runtimeVersion("0.0.0-other")).toThrow(ReleaseError);
  });
});
