import { bunApiUses } from "#src/bun-api.ts";
import { extractImports, type ImportRef } from "#src/imports.ts";
import { lex, lineAt } from "#src/lexer.ts";
import type { Repo } from "#src/repo.ts";
import { listSourceFiles, type SourceFile } from "#src/sources.ts";
import type { Violation } from "#src/types.ts";

/**
 * Something workspace code must not contain. A pattern matches code tokens (with comments and
 * string contents removed), module references, named Bun APIs, or any of these.
 */
export interface BannedPattern {
  readonly rule: string;
  readonly message: string;
  /** Workspace folders or single files the ban does not apply to, for example `packages/llm`. */
  readonly exempt?: readonly string[];
  /** True if the ban covers product code only, not files under a `test/` folder. */
  readonly productOnly?: boolean;
  /** A token in code. Must have the `g` flag. */
  readonly token?: RegExp;
  /** A module reference that is banned. */
  readonly ref?: (ref: ImportRef) => boolean;
  /** Bun APIs that are banned, by name: `Bun.x`, `Bun["x"]` or `x` imported from "bun". */
  readonly bunApi?: readonly string[];
}

/** Matches a module or one of its subpaths, with or without the `node:` prefix. */
export function nodeModule(...names: string[]): (ref: ImportRef) => boolean {
  const banned = names.flatMap((name) => [name, `node:${name}`]);
  return (ref) =>
    ref.specifier !== null &&
    banned.some((name) => ref.specifier === name || ref.specifier?.startsWith(`${name}/`));
}

/**
 * Regex source for `name` used as a value: not an object key or type member (`name:`, unless
 * after `?` in a conditional), and not a property (`x.name`) unless `allowMember` is set.
 */
export function valueUse(name: string, allowMember = false): string {
  const before = allowMember ? String.raw`(?<![\w$])` : String.raw`(?<![\w$.])`;
  return String.raw`${before}${name}\b(?!\s*\??\s*:)|(?<=\?\s*)${name}\b`;
}

function fileViolations(file: SourceFile, patterns: readonly BannedPattern[]): Violation[] {
  const active = patterns.filter(
    (p) =>
      !p.exempt?.some((path) => path === file.workspace || path === file.path) &&
      !(p.productOnly && file.area === "test"),
  );
  if (active.length === 0) return [];
  const views = lex(file.text, { jsx: /\.[jt]sx$/i.test(file.path) });
  const refs = extractImports(file.text);
  const bunUses = bunApiUses(file.text, views, refs);
  const found = new Map<string, Violation>();
  const add = (pattern: BannedPattern, line: number) => {
    const key = `${line}\u0000${pattern.rule}`;
    if (!found.has(key)) {
      found.set(key, { file: file.path, line, rule: pattern.rule, message: pattern.message });
    }
  };

  for (const pattern of active) {
    if (pattern.token) {
      for (const m of views.bare.matchAll(pattern.token)) add(pattern, lineAt(file.text, m.index));
    }
    const refMatches = pattern.ref;
    if (refMatches) {
      for (const ref of refs.filter(refMatches)) add(pattern, ref.line);
    }
    const names = new Set(pattern.bunApi ?? []);
    for (const use of bunUses) {
      if (names.size > 0 && (names.has(use.name) || use.name === "*")) add(pattern, use.line);
    }
  }
  return [...found.values()].sort((a, b) => a.line - b.line);
}

/**
 * Scans every code file of every product workspace (packages and apps; src, test and any other
 * folder; fixtures excepted) for the banned patterns. `productOnly` patterns skip test folders.
 */
export function scanBanned(repo: Repo, patterns: readonly BannedPattern[]): Violation[] {
  return listSourceFiles(repo).flatMap((file) => fileViolations(file, patterns));
}
