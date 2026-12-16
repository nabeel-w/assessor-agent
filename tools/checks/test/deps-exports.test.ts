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
    [{ ...STORE_EXPORTS, "./a/": "./src/" }],
    [{ ...STORE_EXPORTS, "./a/": "./src/audit.ts" }],
    [{ ...STORE_EXPORTS, "./a": "./src/" }],
  ])("a store folder mapping, key or target ending in / (review row 1): %j", (exports) => {
    const files = {
      ...withExports("packages/store", exports),
      "apps/cli/src/zz.ts": 'import { writeAuditSeal } from "@aa/store/a/audit.ts";\n',
    };
    expect(reports(files)).toEqual([MANIFEST("packages/store")]);
  });

  test.each([
    [{ ...STORE_EXPORTS, "./a": "./src/%61udit.ts" }],
    [{ ...STORE_EXPORTS, "./%61": "./src/index.ts" }],
  ])(
    "a store entry with a percent sign, which Bun decodes in a target (review row 2): %j",
    (exports) => {
      const files = {
        ...withExports("packages/store", exports),
        "apps/cli/src/zz.ts": 'import { writeAuditSeal } from "@aa/store/a";\n',
      };
      expect(reports(files)).toEqual([MANIFEST("packages/store")]);
    },
  );

  test("an ingest target that percent-encodes a dist segment (review row 3)", () => {
    const files = {
      ...withExports("packages/ingest", { ".": "./src/index.ts", "./zz": "./src/%64ist/x.ts" }),
      "packages/ingest/src/dist/x.ts": 'export * from "@aa/store/audit";\n',
      "apps/cli/src/zz.ts": 'import { writeAuditSeal } from "@aa/ingest/zz";\n',
    };
    expect(reports(files)).toEqual([MANIFEST("packages/ingest")]);
  });

  test.each([
    ['"./a": "./src/index.ts"', '"./a": "./src/audit.ts",\n    "./a": "./src/index.ts"'],
    ['"exports": {', '"exports": { "./a": "./src/audit.ts" },\n  "exports": {'],
    ['"./a": "./src/index.ts"', '"./a": "./src/audit.ts",\n    "\\u002e/a": "./src/index.ts"'],
  ])(
    "a duplicate store key, which Bun reads first and JSON.parse last (review row 4)",
    (from, to) => {
      const text = withExports("packages/store", { ...STORE_EXPORTS, "./a": "./src/index.ts" });
      const manifest = text["packages/store/package.json"]?.replace(from, to) ?? "";
      expect(manifest).not.toEqual(text["packages/store/package.json"]);
      const files = {
        "packages/store/package.json": manifest,
        "apps/cli/src/zz.ts": 'import { writeAuditSeal } from "@aa/store/a";\n',
      };
      expect(reports(files)).toEqual([MANIFEST("packages/store")]);
    },
  );

  test.each([
    [{ main: "./src/index.ts" }, 2],
    [{ main: "./test/zzfx/x.ts" }, 2],
    [{}, 1],
    [{ exports: { ".": "./src/index.ts" }, module: "./src/index.ts" }, 1],
    [{ exports: { ".": "./src/index.ts" }, browser: "./src/index.ts" }, 1],
  ])(
    "an ingest manifest without exports, or with main, module or browser (review row 5): %j",
    (fields, count) => {
      const { exports: _, ...clean } = JSON.parse(
        cleanFiles()["packages/ingest/package.json"] ?? "{}",
      );
      const files = {
        "packages/ingest/package.json": json({ ...clean, ...fields }),
        "packages/ingest/test/zzfx/x.ts": 'export * from "@aa/store/audit";\n',
        "apps/cli/src/zz.ts": 'import { writeAuditSeal } from "@aa/ingest/test/zzfx/x.ts";\n',
      };
      expect(reports(files)).toEqual(Array(count).fill(MANIFEST("packages/ingest")));
    },
  );

  test.each([["main"], ["module"], ["browser"]])("an app manifest with %s", (field) => {
    const files = withExports("apps/cli", undefined);
    const manifest = JSON.parse(files["apps/cli/package.json"] ?? "{}");
    const app = { "apps/cli/package.json": json({ ...manifest, [field]: "./src/index.ts" }) };
    expect(reports(app)).toEqual([MANIFEST("apps/cli")]);
  });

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
