import { describe, expect, test } from "bun:test";
import { extractImports } from "#src/imports.ts";
import { lex, lineAt } from "#src/lexer.ts";

describe("lex", () => {
  test("blanks comments in both views and keeps length and newlines", () => {
    const source = 'a(); // fetch(x)\n/* eval(y)\n */ b("s");\n';
    const { code, bare } = lex(source);
    expect(code.length).toBe(source.length);
    expect(bare.length).toBe(source.length);
    expect(code).not.toContain("fetch");
    expect(code).not.toContain("eval");
    expect(code.split("\n").length).toBe(source.split("\n").length);
  });

  test("keeps string contents in code and blanks them in bare", () => {
    const { code, bare } = lex("const s = \"fetch(url)\"; const t = 'it\\'s';");
    expect(code).toContain('"fetch(url)"');
    expect(bare).not.toContain("fetch");
    expect(bare).not.toContain("it");
  });

  test("blanks template text but keeps template expressions as code", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the string is source code under test
    const { bare } = lex("const s = `fetch( ${fetch(u)} ${`x ${eval(1)}`} WebSocket`;");
    expect(bare.match(/fetch/g)?.length).toBe(1);
    expect(bare).toContain("eval(1)");
    expect(bare).not.toContain("WebSocket");
  });

  test("treats a regex literal as a literal and a slash after a value as division", () => {
    const { bare } = lex("const r = /fetch\\(['\"]/g; const d = a / b / c; eval(x);");
    expect(bare).not.toContain("fetch");
    expect(bare).toContain("a / b / c");
    expect(bare).toContain("eval(x)");
  });

  test("rewrites member access by string literal as dot access in bare, keeping length", () => {
    const source = 'Bun["connect"](o); crypto?.[\'subtle\']; const a = ["eval"]; f( ["x"]);';
    const { bare } = lex(source);
    expect(bare.length).toBe(source.length);
    expect(bare).toContain("Bun.connect");
    expect(bare).toContain("crypto?.subtle");
    expect(bare).not.toContain("eval");
    expect(bare).not.toContain("x");
  });

  test("lineAt counts from 1", () => {
    expect(lineAt("a\nb\nc", 0)).toBe(1);
    expect(lineAt("a\nb\nc", 4)).toBe(3);
  });
});

describe("extractImports", () => {
  test("finds static, re-export, side-effect, dynamic and require references with lines", () => {
    const source = [
      'import { a } from "@aa/core";',
      "import type {",
      "  B,",
      '} from "#src/b.ts";',
      'export * from "./c.ts";',
      'import "node:net";',
      'const d = await import("@aa/llm");',
      'const e = require("bun:sqlite");',
    ].join("\n");
    expect(extractImports(source)).toEqual([
      { kind: "static", specifier: "@aa/core", line: 1, names: ["a"] },
      { kind: "static", specifier: "#src/b.ts", line: 2, names: ["B"] },
      { kind: "static", specifier: "./c.ts", line: 5, names: ["*"] },
      { kind: "side-effect", specifier: "node:net", line: 6 },
      { kind: "dynamic", specifier: "@aa/llm", line: 7 },
      { kind: "require", specifier: "bun:sqlite", line: 8 },
    ]);
  });

  test("reports a computed dynamic import or require with a null specifier", () => {
    const refs = extractImports(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the string is source code under test
      "await import(name);\nrequire(`./${x}`);\nawait import(`./fixed.ts`);",
    );
    expect(refs.map((r) => r.specifier)).toEqual([null, null, "./fixed.ts"]);
  });

  test("ignores imports inside comments and strings, and method calls named import", () => {
    const source = [
      '// import x from "@aa/store";',
      "const s = \"import y from '@aa/store'\";",
      "loader.import(path);",
      "const m = import.meta.url;",
    ].join("\n");
    expect(extractImports(source)).toEqual([]);
  });

  test("records the names a static import or re-export brings in", () => {
    const source = [
      'import { connect, serve as start, type Serve } from "bun";',
      'import * as B from "bun";',
      'import D, { password } from "bun";',
      'export { secrets } from "bun";',
      'export * from "bun";',
      'import "bun";',
    ].join("\n");
    expect(extractImports(source)).toEqual([
      { kind: "static", specifier: "bun", line: 1, names: ["connect", "serve", "Serve"] },
      { kind: "static", specifier: "bun", line: 2, names: [], namespace: "B" },
      { kind: "static", specifier: "bun", line: 3, names: ["password"], namespace: "D" },
      { kind: "static", specifier: "bun", line: 4, names: ["secrets"] },
      { kind: "static", specifier: "bun", line: 5, names: ["*"] },
      { kind: "side-effect", specifier: "bun", line: 6 },
    ]);
  });

  test("treats module.require as a require", () => {
    expect(extractImports('const n = module.require("node:net");')).toEqual([
      { kind: "require", specifier: "node:net", line: 1 },
    ]);
  });

  test("treats import.meta.require, in dot, bracket and optional forms, as a require", () => {
    const source = [
      'import.meta.require("@aa/store/audit");',
      "import.meta['require'](\"node:net\");",
      'import . meta ?. require ( "node:dns" );',
      'import.meta.require?.("node:tls");',
      "import.meta.require(name);",
    ].join("\n");
    expect(extractImports(source)).toEqual([
      { kind: "require", specifier: "@aa/store/audit", line: 1 },
      { kind: "require", specifier: "node:net", line: 2 },
      { kind: "require", specifier: "node:dns", line: 3 },
      { kind: "require", specifier: "node:tls", line: 4 },
      { kind: "require", specifier: null, line: 5 },
    ]);
  });

  test("still skips other methods named require or import", () => {
    expect(extractImports('loader.require("x");\nmeta.require("y");\nx.import("z");')).toEqual([]);
  });

  test("accepts import attributes after a literal specifier", () => {
    const refs = extractImports('const j = await import("./a.json", { with: { type: "json" } });');
    expect(refs).toEqual([{ kind: "dynamic", specifier: "./a.json", line: 1 }]);
  });
});
