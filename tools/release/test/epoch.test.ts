import { describe, expect, test } from "bun:test";
import { epochToIso, parseEpoch, reproducibleEnv } from "#src/epoch.ts";

describe("parseEpoch", () => {
  test.each([
    ["1765756800", 1_765_756_800],
    [" 0\n", 0],
    ["253402300799", 253_402_300_799],
  ])("reads %j", (text, epoch) => {
    expect(parseEpoch(text)).toBe(epoch);
  });

  test.each(["", "-1", "1.5", "1e9", "0x10", "253402300800", "abc"])("rejects %j", (text) => {
    expect(parseEpoch(text)).toBeUndefined();
  });
});

describe("epochToIso", () => {
  test("writes whole seconds in UTC", () => {
    expect(epochToIso(0)).toBe("1970-01-01T00:00:00Z");
    expect(epochToIso(1_765_756_800)).toBe("2025-12-15T00:00:00Z");
  });
});

describe("reproducibleEnv", () => {
  test("fixes the epoch, time zone and locale and keeps the rest", () => {
    const env = reproducibleEnv({ PATH: "/bin", TZ: "Australia/Sydney", UNSET: undefined }, 42);
    expect(env).toEqual({
      PATH: "/bin",
      TZ: "UTC",
      LC_ALL: "C",
      LANG: "C",
      SOURCE_DATE_EPOCH: "42",
    });
  });
});
