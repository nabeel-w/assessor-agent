import { describe, expect, test } from "bun:test";
import { checkDeps } from "#src/checks/deps.ts";
import { cleanFiles, repoWith } from "./support.ts";

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** A workspace's clean manifest with an `exports` field. */
const withExports = (workspace: string, exports: unknown) => ({
  [`${workspace}/package.json`]: json({
    ...JSON.parse(cleanFiles()[`${workspace}/package.json`] ?? "{}"),
    exports,
  }),
});

const STORE_AUDIT = { "packages/store/src/audit.ts": "export const writeAuditSeal = 1;\n" };
/** store's own exports today. */
const STORE_EXPORTS = {
  ".": "./src/index.ts",
  "./audit": "./src/audit.ts",
  "./testing": "./test/support/testing.ts",
};

const reports = (files: Record<string, string>) =>
  checkDeps(repoWith({ ...STORE_AUDIT, ...files })).violations.map((v) => `${v.file} ${v.rule}`);

const MANIFEST = (workspace: string) => `${workspace}/package.json deps/resolution-config`;

describe("check:deps refuses exports that load what the imports do not name", () => {
  test("an ingest key into dist, which no check scans (review probe 1)", () => {
    const files = {
      ...withExports("packages/ingest", { ".": "./src/index.ts", "./zz": "./dist/x.ts" }),
      "packages/ingest/dist/x.ts": 'export * from "@aa/store/audit";\n',
      "apps/cli/src/zz.ts": 'import { writeAuditSeal } from "@aa/ingest/zz";\n',
    };
    expect(reports(files)).toEqual([MANIFEST("packages/ingest")]);
  });

  test("an ingest key into test code, where @aa/store/audit is allowed (review probe 2)", () => {
    const files = {
      ...withExports("packages/ingest", { ".": "./src/index.ts", "./zz": "./test/zzfx/x.ts" }),
      "packages/ingest/test/zzfx/x.ts": 'export * from "@aa/store/audit";\n',
      "apps/cli/src/zz.ts": 'import { writeAuditSeal } from "@aa/ingest/zz";\n',
    };
    expect(reports(files)).toEqual([MANIFEST("packages/ingest")]);
  });

  test('a store "./*" pattern key (review probe 3)', () => {
    const files = {
      ...withExports("packages/store", { ...STORE_EXPORTS, "./*": "./src/*" }),
      "packages/ingest/src/zz.ts": 'import { writeAuditSeal } from "@aa/store/audit.ts";\n',
    };
    expect(reports(files)).toEqual([MANIFEST("packages/store")]);
  });

  test.each([["./src/audit.ts"], ["./src/audit"], ["./src/Audit.ts"], ["./src/audit.ts. "]])(
    'a second store key, "./a", for the seal writer\'s file as %j (review probe 4)',
    (target) => {
      const files = {
        ...withExports("packages/store", { ...STORE_EXPORTS, "./a": target }),
        "packages/ingest/src/zz.ts": 'import { writeAuditSeal } from "@aa/store/a";\n',
      };
      expect(reports(files)).toEqual([MANIFEST("packages/store")]);
    },
  );

  test.each([
    [{ ".": "./src/index.ts", "./zz/*": "./src/zz/*.ts" }],
    [{ ".": "./src/index.ts", "./*.ts": "./src/x.ts" }],
    [{ import: "./src/index.ts" }],
    [{ ".": { bun: "./dist/x.ts", default: "./src/index.ts" } }],
    [{ ".": ["./src/index.ts"] }],
    [{ ".": null }],
    [{ ".": "./src/../../store/src/audit.ts" }],
    [{ ".": "./src/node_modules/x.ts" }],
    [{ ".": "./src/dist/x.ts" }],
    [{ ".": ".\\dist\\x.ts" }],
    [{ ".": "./index.ts" }],
    [{ ".": "./test/x.ts" }],
    [{ "./testing": "./src/x.ts" }],
    [{ "./testing": "./test/../src/x.ts" }],
    [{ "./x": "../store/src/audit.ts" }],
    ["./src/index.ts"],
  ])("an ingest manifest with exports %j", (exports) => {
    expect(reports(withExports("packages/ingest", exports))).toEqual([MANIFEST("packages/ingest")]);
  });

  test("allows today's exports: literal keys to ./src/, ./testing to ./test/, store's ./audit", () => {
    const files = {
      ...withExports("packages/store", STORE_EXPORTS),
      ...withExports("packages/core", {
        ".": "./src/index.ts",
        "./testing": "./test/support/t.ts",
      }),
      ...withExports("packages/ingest", { ".": "./src/index.ts" }),
      ...withExports("apps/cli", undefined),
      "packages/audit/src/seal.ts": 'import { writeAuditSeal } from "@aa/store/audit";\n',
    };
    expect(reports(files)).toEqual([]);
  });
});
