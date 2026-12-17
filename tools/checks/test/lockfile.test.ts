import { describe, expect, test } from "bun:test";
import { keyToNames, parseLockfile } from "#src/lockfile.ts";

const LOCK = `{
  "lockfileVersion": 1,
  "workspaces": {
    "": { "name": "root", "dependencies": { "a": "1.0.0", "@aa/x": "workspace:*" }, "devDependencies": { "d": "1.0.0" } },
    "packages/x": { "name": "@aa/x", "optionalDependencies": { "o": "1.0.0" } },
  },
  "packages": {
    "@aa/x": ["@aa/x@workspace:packages/x"],
    "a": ["a@1.0.0", "", { "dependencies": { "b": "^1" }, "peerDependencies": { "p": "*", "q": "*" }, "optionalPeers": ["q"] }, "sha512-AA=="],
    "a/@s/b": ["@s/b@1.0.0", "", { "os": "linux" }],
  },
}`;

describe("parseLockfile", () => {
  test("reads packages with integrity and run-time requirements", () => {
    expect(parseLockfile(LOCK)?.packages).toEqual([
      {
        key: "a",
        name: "a",
        version: "1.0.0",
        platformSpecific: false,
        integrity: "sha512-AA==",
        requires: ["b", "p"],
      },
      {
        key: "a/@s/b",
        name: "@s/b",
        version: "1.0.0",
        platformSpecific: true,
        integrity: "",
        requires: [],
      },
    ]);
  });

  test("reads workspaces with their third-party run-time dependencies", () => {
    expect(parseLockfile(LOCK)?.workspaces).toEqual([
      { path: "", name: "root", runtime: ["a"] },
      { path: "packages/x", name: "@aa/x", runtime: ["o"] },
    ]);
  });

  test.each(["", "[]", "{}", '{"packages": []}'])("is undefined for %j", (text) => {
    expect(parseLockfile(text)).toBeUndefined();
  });
});

describe("keyToNames", () => {
  test("splits nested keys, keeping scopes whole", () => {
    expect(keyToNames("a/@s/b/c")).toEqual(["a", "@s/b", "c"]);
  });
});
