import { describe, expect, test } from "bun:test";
import { checkLocation } from "#src/checks/location.ts";
import { checkNetwork } from "#src/checks/network.ts";
import { extractImports } from "#src/imports.ts";
import { lex, lexOptionsFor } from "#src/lexer.ts";
import { repoWith, rulesOf } from "./support.ts";

const jsx = { jsx: true };
const plantedTsx = (code: string) => {
  const repo = repoWith({ "packages/ingest/src/planted.tsx": code });
  return [...rulesOf(checkNetwork(repo)), ...rulesOf(checkLocation(repo))];
};

describe("lex with JSX", () => {
  test("reads JSX only in .jsx and .tsx files", () => {
    expect(lexOptionsFor("packages/ui/src/a.tsx")).toEqual(jsx);
    expect(lexOptionsFor("packages/ui/src/a.jsx")).toEqual(jsx);
    expect(lexOptionsFor("packages/ui/src/a.ts")).toEqual({ jsx: false });
  });

  test("blanks JSX text in bare and keeps the code inside braces", () => {
    const source = "const a = <Text>Could not fetch {name}; run aa eval</Text>;";
    const { code, bare } = lex(source, jsx);
    expect(bare.length).toBe(source.length);
    expect(code).toContain("Could not fetch");
    expect(bare).not.toContain("fetch");
    expect(bare).not.toContain("eval");
    expect(bare).toContain("{name}");
  });

  test("keeps calls inside JSX expressions as code", () => {
    const { bare } = lex("const a = <p title={fetch(u)}>{eval(x)}</p>;", jsx);
    expect(bare).toContain("fetch(u)");
    expect(bare).toContain("eval(x)");
  });

  test("a closing tag does not start a regex that hides the code after it", () => {
    const { bare } = lex("const a = <b>x</b>; fetch(u); const c = <i/>;", jsx);
    expect(bare).toContain("fetch(u)");
  });

  test("a lone backtick in JSX text does not open a template", () => {
    const { bare } = lex("const a = <p>it's ` here</p>; fetch(u);", jsx);
    expect(bare).toContain("fetch(u)");
  });

  test("nested elements, fragments and elements inside expressions", () => {
    const source = "const a = <><ul>{xs.map((x) => <li key={x}>subtle {x}</li>)}</ul></>; eval(y);";
    const { bare } = lex(source, jsx);
    expect(bare).not.toContain("subtle");
    expect(bare).toContain("eval(y)");
  });

  test("generic arrows and comparisons are not elements", () => {
    const { bare } = lex("const f = <T,>(x: T) => x; const g = a < b && c > d; fetch(u);", jsx);
    expect(bare).toContain("a < b && c > d");
    expect(bare).toContain("fetch(u)");
  });

  test("a postfix increment ends a value, so the slash after it is division", () => {
    for (const options of [{}, jsx]) {
      const { bare } = lex("let i = 0; const h = i++ / 2; fetch(u); const k = i-- / 2;", options);
      expect(bare).toContain("fetch(u)");
    }
  });

  test("imports in a .tsx file are found after JSX", () => {
    const refs = extractImports('const a = <p>"</p>;\nimport("node:net");', jsx);
    expect(refs.map((ref) => ref.specifier)).toEqual(["node:net"]);
  });
});

describe("checks on .tsx files", () => {
  test.each([
    "export const A = () => <Text>Could not fetch the file</Text>;",
    "export const A = () => <Text>subtle</Text>;",
    "export const A = () => <Text>Run aa eval to score it</Text>;",
    "export const A = () => <Text>WebSocket, Worker and Function are words here</Text>;",
  ])("JSX text with banned words passes: %s", (code) => {
    expect(plantedTsx(code)).toEqual([]);
  });

  test.each([
    ["export const A = () => <a>x</a>; fetch(u);", "network/fetch"],
    ["export const A = () => <p>it's `</p>; eval(x);", "location/eval"],
    ["let i = 0; i++ / 2; fetch(u);", "network/fetch"],
  ])("a banned call after JSX still fails: %s", (code, rule) => {
    expect(plantedTsx(code)).toEqual([rule]);
  });
});
