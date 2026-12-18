import { describe, expect, test } from "bun:test";
import { checkLocation } from "#src/checks/location.ts";
import { memoryRepo } from "#src/repo.ts";
import { cleanFiles, repoWith, rulesOf } from "./support.ts";

const plantedIn = (workspace: string, code: string) =>
  checkLocation(repoWith({ [`${workspace}/src/planted.ts`]: code }));

describe("check:location", () => {
  test("passes on a clean repo", () => {
    expect(checkLocation(memoryRepo(cleanFiles())).violations).toEqual([]);
  });

  test.each([
    ["const k = await crypto.subtle.generateKey(a, true, u);", "location/crypto"],
    ["const k = globalThis.crypto.subtle;", "location/crypto"],
    ['import { argon2Sync } from "node:crypto";', "location/crypto"],
    ['import { createHash } from "crypto";', "location/crypto"],
    ['await Bun.secrets.get({ service: "aa", name: "k" });', "location/crypto"],
    ['const h = new Bun.CryptoHasher("sha256");', "location/crypto"],
    ["await Bun.password.hash(p);", "location/crypto"],
    ['import { Database } from "bun:sqlite";', "location/sql"],
    ['import { CryptoHasher, password, secrets } from "bun";', "location/crypto"],
    ['import * as B from "bun"; const h = new B.CryptoHasher("sha256");', "location/crypto"],
    ['const s = Bun["secrets"];', "location/crypto"],
    ["const { password } = Bun;", "location/crypto"],
    ["const { subtle } = crypto;", "location/crypto"],
    ["const { subtle } = globalThis.crypto;", "location/crypto"],
    ['const s = crypto["subtle"];', "location/crypto"],
    ["function f(k: SubtleCrypto) {}", "location/crypto"],
  ])("fails outside the owning package on %s", (code, rule) => {
    expect([...new Set(rulesOf(plantedIn("packages/search", code)))]).toEqual([rule]);
  });

  test.each([
    ['import { SQL } from "bun"; new SQL("sqlite://x.db");'],
    ['import { sql } from "bun";'],
    ['const db = new Bun.SQL(":memory:", { adapter: "sqlite" });'],
    ["await Bun.sql`select 1`;"],
  ])("fails on Bun's SQL client outside packages/store: %s", (code) => {
    expect(rulesOf(checkLocation(repoWith({ "packages/search/src/db.ts": code })))).toContain(
      "location/sql",
    );
    expect(checkLocation(repoWith({ "packages/store/src/db.ts": code })).violations).toEqual([]);
  });

  test("allows crypto in packages/crypto and bun:sqlite in packages/store", () => {
    const crypto =
      'import "node:crypto";\nconst k = crypto.subtle;\nconst h = new Bun.CryptoHasher("sha256");\n';
    expect(plantedIn("packages/crypto", crypto).violations).toEqual([]);
    expect(
      plantedIn("packages/store", 'import { Database } from "bun:sqlite";\n').violations,
    ).toEqual([]);
    expect(rulesOf(plantedIn("packages/store", "const k = crypto.subtle;\n"))).toEqual([
      "location/crypto",
    ]);
    expect(rulesOf(plantedIn("packages/crypto", 'import "bun:sqlite";\n'))).toEqual([
      "location/sql",
    ]);
  });

  test.each([
    ["eval(code);", "location/eval"],
    ['const f = new Function("return 1");', "location/eval"],
    ['import { dlopen } from "bun:ffi";', "location/native"],
    ['const addon = require("./addon.node");', "location/native"],
    ['import addon from "./build/addon.node";', "location/native"],
    ["const m = await import(modulePath);", "location/computed-import"],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the string is source code under test
    ["const m = await import(`./plugins/${name}.ts`);", "location/computed-import"],
    ["const m = require(name);", "location/computed-import"],
    ['const b = process.binding("fs");', "location/process-binding"],
    ["globalThis.eval(x);", "location/eval"],
    ["(0, eval)(x);", "location/eval"],
    ["const e = eval;", "location/eval"],
    ['const f = Function("return this")();', "location/eval"],
    ['const f = new globalThis.Function("return 1");', "location/eval"],
    ['const f = Reflect.construct(Function, ["return 1"]);', "location/eval"],
    ['const f = globalThis["Function"]("x");', "location/eval"],
    ['process.dlopen(m, "./x.node");', "location/native"],
    ['import { createRequire } from "node:module";', "location/require"],
    ["const r = createRequire(import.meta.url);", "location/require"],
    ['const n = module.require("node:path");', "location/require"],
    ['import.meta.require("@aa/store/audit");', "location/require"],
    ['import.meta.require("../node_modules/@aa/store/src/audit.ts");', "location/require"],
    ['import.meta["require"]("@aa/store/audit");', "location/require"],
    ['import.meta.require("node:net");', "location/require"],
    ['const r = require; r("@aa/store/audit");', "location/require"],
    ['require.call(null, "../node_modules/@aa/store/src/audit.ts");', "location/require"],
    ['require?.("@aa/store/audit");', "location/require"],
    ['globalThis.require("@aa/store/audit");', "location/require"],
    ['const k = "require"; import.meta[k]("@aa/store/audit");', "location/require"],
    ["const { require: r } = import.meta;", "location/require"],
    ["const m = import.meta;", "location/require"],
    ["const pick = ok ? require : other;", "location/require"],
    ['const m = module; m.require("@aa/store/audit");', "location/require"],
    ['const { require: r } = module; r("@aa/store/audit");', "location/require"],
    [
      '(module as { require: (id: string) => unknown }).require("@aa/store/audit");',
      "location/require",
    ],
    ["const pick = ok ? module : other;", "location/require"],
    [
      'import * as nm from "node:module"; nm["create" + "Require"](u)("@aa/store/audit");',
      "location/require",
    ],
    [
      'const nm = await import("node:module"); nm["create" + "Require"](u)("x");',
      "location/require",
    ],
    ['import m from "module";', "location/require"],
    ['const m = require("node:module");', "location/require"],
    [
      'const mm = process.getBuiltinModule("module"); mm["create" + "Require"](u)("x");',
      "location/require",
    ],
    ['const c = process.getBuiltinModule("node:net").connect;', "location/require"],
    [
      'const W = process.getBuiltinModule("node:worker_threads")["Wor" + "ker"];',
      "location/require",
    ],
    ['const h = process.getBuiltinModule("node:crypto").createHash;', "location/require"],
    ["const { getBuiltinModule: g } = process;", "location/require"],
    ['process.mainModule.require("@aa/store/audit");', "location/require"],
    ['process.mainModule?.require("@aa/store/audit");', "location/require"],
    ["const { mainModule } = process;", "location/require"],
    ['const declare = 1;\ndeclare\nmodule.require("@aa/store/audit");', "location/require"],
    [
      'new Worker(new URL("../node_modules/@aa/store/test/x.ts", import.meta.url).href);',
      "location/worker",
    ],
    ['const w = new globalThis.Worker("./x.ts");', "location/worker"],
    ["const W = Worker;", "location/worker"],
    ['import { Worker } from "node:worker_threads";', "location/worker"],
    ['Bun.plugin({ name: "p", setup() {} });', "location/worker"],
    ['import { plugin } from "bun";', "location/worker"],
  ])("fails anywhere in product code on %s", (code, rule) => {
    for (const workspace of ["packages/crypto", "packages/store", "packages/llm", "apps/cli"]) {
      expect(rulesOf(plantedIn(workspace, code))).toEqual([rule]);
    }
  });

  test("applies crypto and SQL location rules to tests, fixtures and every folder", () => {
    const report = checkLocation(
      repoWith({
        "packages/search/test/db.test.ts": 'import "bun:sqlite";\n',
        "packages/search/test/hash.test.ts": 'import { createHash } from "node:crypto";\n',
        "packages/search/lib/keys.ts": "const k = crypto.subtle;\n",
        "packages/search/index.ts": 'import { Database } from "bun:sqlite";\n',
        "packages/search/test/fixtures/hostile.ts": "const k = crypto.subtle; eval(x);\n",
      }),
    );
    expect(report.violations.map((v) => `${v.file} ${v.rule}`).sort()).toEqual([
      "packages/search/index.ts location/sql",
      "packages/search/lib/keys.ts location/crypto",
      "packages/search/test/db.test.ts location/sql",
      "packages/search/test/fixtures/hostile.ts location/crypto",
      "packages/search/test/hash.test.ts location/crypto",
    ]);
  });

  test("does not flag a property or variable merely named subtle", () => {
    const code =
      "const theme = { subtle: 1 };\nconst c = theme.subtle;\nconst s = palette?.subtle;\n";
    expect(plantedIn("apps/cli", code).violations).toEqual([]);
  });

  test("treats only the top-level test folder and fixtures as test code", () => {
    const report = checkLocation(repoWith({ "packages/search/src/test/run.ts": "eval(code);\n" }));
    expect(rulesOf(report)).toEqual(["location/eval"]);
  });

  test("lets only the OCR thread's two files start a worker thread, and neither use Bun.plugin", () => {
    const thread = 'import { Worker } from "node:worker_threads";\nnew Worker(path);\n';
    const report = checkLocation(
      repoWith({
        "packages/parse/src/ocr/thread.ts": `${thread}Bun.plugin({ name: "p", setup() {} });\n`,
        "packages/parse/src/ocr/ocr-worker.ts":
          'import { parentPort } from "node:worker_threads";\n',
        "packages/parse/src/ocr/engine.ts": thread,
        "packages/ingest/src/ocr/thread.ts": thread,
      }),
    );
    expect(report.violations.map((v) => `${v.file}:${v.line} ${v.rule}`)).toEqual([
      "packages/ingest/src/ocr/thread.ts:1 location/worker",
      "packages/ingest/src/ocr/thread.ts:2 location/worker",
      "packages/parse/src/ocr/engine.ts:1 location/worker",
      "packages/parse/src/ocr/engine.ts:2 location/worker",
      "packages/parse/src/ocr/thread.ts:3 location/worker",
    ]);
  });

  test("lets only the sandbox's Job Object file use bun:ffi", () => {
    const ffi = 'import { dlopen } from "bun:ffi";\n';
    const report = checkLocation(
      repoWith({
        "packages/sandbox/src/job-object.ts": ffi,
        "packages/sandbox/src/runner.ts": ffi,
        "packages/parse/src/job-object.ts": ffi,
      }),
    );
    expect(report.violations.map((v) => `${v.file}:${v.line} ${v.rule}`)).toEqual([
      "packages/parse/src/job-object.ts:1 location/native",
      "packages/sandbox/src/runner.ts:1 location/native",
    ]);
  });

  test("lets test code use import.meta.require and Worker", () => {
    const code = 'import.meta.require("./x.ts");\nnew Worker("./w.ts");\n';
    expect(checkLocation(repoWith({ "packages/search/test/w.test.ts": code })).violations).toEqual(
      [],
    );
  });

  test("applies product-code rules outside test folders only", () => {
    const report = checkLocation(
      repoWith({
        "packages/search/lib/run.ts": "eval(code);\n",
        "packages/search/scripts/load.mjs": "const m = await import(name);\n",
        "packages/search/test/dyn.test.ts": "const m = await import(name);\neval(x);\n",
      }),
    );
    expect(report.violations.map((v) => `${v.file} ${v.rule}`).sort()).toEqual([
      "packages/search/lib/run.ts location/eval",
      "packages/search/scripts/load.mjs location/computed-import",
    ]);
  });

  test("ignores banned words in comments, strings and members, and literal dynamic imports", () => {
    const report = checkLocation(
      repoWith({
        "packages/search/src/ok.ts": [
          "// never use crypto.subtle or eval( here",
          'const note = "new Function and bun:sqlite are banned";',
          'const lazy = await import("@aa/core");',
          "const value = model.evaluate(x);",
          "const r = model.eval(x);",
          "const opts = { eval: false, subtle: 1 };",
          'const words = ["subtle", "eval"];',
          'const ok = typeof x === "function";',
          'const n = require("node:path");',
          "const dir = import.meta.dir;",
          "const url = new URL(import.meta.url);",
          "loader.require(x);",
          "const flags = { require: true, Worker: 1, plugin: 2, module: 3 };",
          "type Opts = { require?: boolean; module: string };",
          "// module.require and process.mainModule are banned",
          'const why = "module.require(x) and mainModule";',
          "const name = spec.module;",
          'import * as path from "node:path";',
          "const builtin = { getBuiltin: 1 };",
          'declare module "*.gz" {',
          "  const path: string;",
          "}",
          "worker.postMessage(x);",
          "const p = build.plugin;",
        ].join("\n"),
      }),
    );
    expect(report.violations).toEqual([]);
  });
});
