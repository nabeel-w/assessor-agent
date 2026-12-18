import { type Host, hostApiReport } from "#src/host-api.ts";
import { extractImports, type ImportRef } from "#src/imports.ts";
import { lex, lexOptionsFor, lineAt } from "#src/lexer.ts";
import type { Repo } from "#src/repo.ts";
import { listSourceFiles, type SourceFile } from "#src/sources.ts";
import type { Violation } from "#src/types.ts";

/**
 * Something workspace code must not contain. A pattern matches code tokens (with comments and
 * string contents removed), module references, properties of a host object (`Bun`, `process`,
 * `globalThis`), uses that hide which property of a host is reached, or any of these.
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
  /** Token matches that are not violations, given the bare view, the match's index and length. */
  readonly tokenExcept?: (bare: string, index: number, length: number) => boolean;
  /** A module reference that is banned. */
  readonly ref?: (ref: ImportRef) => boolean;
  /**
   * Host properties that are banned, by host and name: `Bun.x`, `Bun["x"]`, `x` imported from
   * "bun", `const { x } = Bun`, the same through an alias, and `globalThis.x` for the global.
   */
  readonly hostApi?: Partial<Record<Host, readonly string[]>>;
  /** Hosts whose uses that hide which property is reached (an alias, an argument) are banned. */
  readonly hostEscape?: readonly Host[];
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
  const options = lexOptionsFor(file.path);
  const views = lex(file.text, options);
  const refs = extractImports(file.text, options);
  const hosts = hostApiReport(file.text, views, refs);
  const found = new Map<string, Violation>();
  const add = (pattern: BannedPattern, line: number) => {
    const key = `${line}\u0000${pattern.rule}`;
    if (!found.has(key)) {
      found.set(key, { file: file.path, line, rule: pattern.rule, message: pattern.message });
    }
  };

  for (const pattern of active) {
    if (pattern.token) {
      for (const m of views.bare.matchAll(pattern.token)) {
        if (!pattern.tokenExcept?.(views.bare, m.index, m[0].length)) {
          add(pattern, lineAt(file.text, m.index));
        }
      }
    }
    const refMatches = pattern.ref;
    if (refMatches) {
      for (const ref of refs.filter(refMatches)) add(pattern, ref.line);
    }
    for (const use of hosts.uses) {
      const names = pattern.hostApi?.[use.host];
      if (names?.includes(use.name) || (names !== undefined && use.name === "*")) {
        add(pattern, use.line);
      }
    }
    for (const escape of hosts.escapes) {
      if (pattern.hostEscape?.includes(escape.host)) add(pattern, escape.line);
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
