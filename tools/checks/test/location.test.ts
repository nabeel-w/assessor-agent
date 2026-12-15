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
    ['import { Database } from "bun:sqlite";', "location/sqlite"],
  ])("fails outside the owning package on %s", (code, rule) => {
    expect(rulesOf(plantedIn("packages/search", code))).toEqual([rule]);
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
      "location/sqlite",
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
  ])("fails anywhere in product code on %s", (code, rule) => {
    for (const workspace of ["packages/crypto", "packages/store", "packages/llm", "apps/cli"]) {
      expect(rulesOf(plantedIn(workspace, code))).toEqual([rule]);
    }
  });

  test("ignores banned words in comments, strings and tests, and literal dynamic imports", () => {
    const report = checkLocation(
      repoWith({
        "packages/search/src/ok.ts": [
          "// never use crypto.subtle or eval( here",
          'const note = "new Function and bun:sqlite are banned";',
          'const lazy = await import("@aa/core");',
          "const value = model.evaluate(x);",
        ].join("\n"),
        "packages/search/test/ok.test.ts": 'import "bun:sqlite";\n',
      }),
    );
    expect(report.violations).toEqual([]);
  });
});
