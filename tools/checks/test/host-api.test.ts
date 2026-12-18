import { describe, expect, test } from "bun:test";
import { checkLocation } from "#src/checks/location.ts";
import { checkNetwork } from "#src/checks/network.ts";
import { hostApiReport } from "#src/host-api.ts";
import { extractImports } from "#src/imports.ts";
import { lex } from "#src/lexer.ts";
import { repoWith, rulesOf } from "./support.ts";

const report = (source: string) => hostApiReport(source, lex(source), extractImports(source));
const uses = (source: string) => report(source).uses.map((use) => `${use.host}.${use.name}`);
const escapes = (source: string) => report(source).escapes.map((escape) => escape.host);

const network = (code: string, path = "packages/ingest/src/planted.ts") =>
  rulesOf(checkNetwork(repoWith({ [path]: code })));
const location = (code: string, path = "packages/ingest/src/planted.ts") =>
  rulesOf(checkLocation(repoWith({ [path]: code })));

describe("hostApiReport", () => {
  test("reads properties by dot, by string key, by destructuring and through aliases", () => {
    expect(uses('Bun.serve(o); Bun["listen"](o); const { connect, s3: s } = Bun;')).toEqual([
      "Bun.serve",
      "Bun.listen",
      "Bun.connect",
      "Bun.s3",
    ]);
    expect(uses("const B = Bun; const C = B; C.serve(o);")).toEqual(["Bun.serve"]);
    expect(uses("const g = globalThis; g.fetch(u); global.fetch(u);")).toEqual([
      "globalThis.fetch",
      "globalThis.fetch",
    ]);
  });

  test("reads the host's module through require and awaited import", () => {
    expect(uses('require("bun").serve(o); (await import("bun")).listen(o);')).toEqual([
      "Bun.serve",
      "Bun.listen",
    ]);
    expect(uses('const B = await import("bun"); B.connect(o);')).toEqual(["Bun.connect"]);
    expect(uses('const p = require("node:process"); p.binding("fs");')).toEqual([
      "process.binding",
    ]);
    expect(uses('export * as B from "bun";')).toEqual(["Bun.*"]);
  });

  test("a use that hides the property is an escape", () => {
    expect(escapes("const fns = Object.values(Bun);")).toEqual(["Bun"]);
    expect(escapes('import("bun").then((b) => b.serve(o));')).toEqual(["Bun"]);
    expect(escapes('Bun["plu" + "gin"](p);')).toEqual(["Bun"]);
    expect(escapes('process["getBuiltin" + "Module"]("module");')).toEqual(["process"]);
    expect(escapes('Reflect.get(globalThis, "fetch");')).toEqual(["globalThis"]);
    expect(escapes("const { ...rest } = Bun;")).toEqual(["Bun"]);
    expect(escapes("const { [key]: v } = process;")).toEqual(["process"]);
    expect(escapes("run({ ...globalThis });")).toEqual(["globalThis"]);
  });

  test("bindings, keys, types and local names called window or self are not escapes", () => {
    const source = [
      "const window = 10; const self = this;",
      "type R = typeof Bun; const o = { Bun: 1 };",
      "const x = ok ? 1 : 2; const { argv } = process;",
    ].join("\n");
    expect(escapes(source)).toEqual([]);
  });
});

describe("check:network sees aliases (#79, #106)", () => {
  test.each([
    ["const B = Bun; B.serve(o);", "network/bun-api"],
    ["const { a: { b } } = x; const { serve } = Bun;", "network/bun-api"],
    ["const { serve: { name } } = Bun;", "network/bun-api"],
    ["const fns = Object.values(Bun);", "network/bun-api"],
    ['require("bun").serve(o);', "network/bun-api"],
    ['(await import("bun")).serve(o);', "network/bun-api"],
    ['import("bun").then((b) => b.serve(o));', "network/bun-api"],
    ['export * as B from "bun";', "network/bun-api"],
    ["const f = global.fetch;", "network/fetch"],
    ["const { fetch: f } = globalThis;", "network/fetch"],
    ["const g = globalThis; g.WebSocket;", "network/socket-api"],
  ])("fails: %s", (code, rule) => {
    expect(network(code)).toEqual([rule]);
  });

  test("an alias of Bun in a test still fails, as tests must not reach the network either", () => {
    expect(network("const B = Bun; B.serve(o);", "packages/ingest/test/a.test.ts")).toEqual([
      "network/bun-api",
    ]);
    expect(network("spy(Object.values(Bun));", "packages/ingest/test/a.test.ts")).toEqual([
      "network/bun-api",
    ]);
  });

  test.each([
    "type F = typeof fetch;",
    "export function make({ fetch }: Deps) { return fetch(u); }",
    "export const make = ({ log, fetch = f0 }: Deps) => fetch(u);",
    "export const make = async ({ fetch }: Deps): Promise<void> => { await fetch(u); };",
  ])("passes, as nothing reaches the global fetch: %s", (code) => {
    expect(network(code)).toEqual([]);
  });

  test("a fetch outside the function whose parameter it is still fails", () => {
    expect(network("export const make = ({ fetch }: Deps) => 1;\nfetch(u);")).toEqual([
      "network/fetch",
    ]);
    expect(network("call({ fetch }, 1);")).toEqual(["network/fetch"]);
    expect(network("if ({ fetch }) {}")).toEqual(["network/fetch"]);
  });
});

describe("check:location sees computed keys, aliases and spawning (#106)", () => {
  test.each([
    ['process["getBuiltin" + "Module"]("module");', ["location/host-escape"]],
    ['[].constructor.constructor("return import(x)")();', ["location/eval"]],
    ["const { constructor: F } = () => 0;", ["location/eval"]],
    ["const B = Bun; B.plugin(p);", ["location/host-escape", "location/worker"]],
    ['Bun["plu" + "gin"](p);', ["location/host-escape"]],
    ['const p = process; p.binding("fs");', ["location/host-escape", "location/process-binding"]],
    ['const { dlopen } = process; dlopen(m, "x.node");', ["location/native"]],
    ["const { Worker: W } = globalThis;", ["location/worker"]],
    ['const B = await import("bun"); B.spawn(["ls"]);', ["location/spawn"]],
    ['Bun.spawn(["ls"]);', ["location/spawn"]],
    ['Bun.spawnSync(["ls"]);', ["location/spawn"]],
    ["await Bun.$`ls`;", ["location/spawn"]],
    ['import { $ } from "bun";', ["location/spawn"]],
    ['import { spawn } from "node:child_process";', ["location/spawn"]],
    ['const cp = await import("child_process");', ["location/spawn"]],
    ["process.execve(path, args);", ["location/spawn"]],
  ])("fails: %s", (code, rules) => {
    expect(location(code)).toEqual(rules);
  });

  test("spawning is allowed in packages/sandbox and in tests", () => {
    const code = 'import { spawn } from "node:child_process"; Bun.spawn(["ls"]);';
    expect(location(code, "packages/sandbox/src/planted.ts")).toEqual([]);
    expect(location(code, "packages/ingest/test/planted.test.ts")).toEqual([]);
  });

  test("naming a property of a host passes", () => {
    const code = [
      "const file = Bun.file(p);",
      "const { argv, platform } = process;",
      "const t = globalThis.setTimeout;",
      "const self = this;",
    ].join("\n");
    expect(location(code)).toEqual([]);
  });

  test("only the network refusal module may hand Bun and globalThis to a helper", () => {
    const code = "pin(globalThis, name); pin(Bun, name);\n";
    expect(location(code, "packages/core/src/offline.ts")).toEqual([]);
    expect(location(code, "packages/core/src/other.ts")).toEqual([
      "location/host-escape",
    ]);
  });
});
