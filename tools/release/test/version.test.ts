import { describe, expect, test } from "bun:test";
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
