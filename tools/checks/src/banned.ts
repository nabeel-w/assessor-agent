import { extractImports, type ImportRef } from "#src/imports.ts";
import { lex, lineAt } from "#src/lexer.ts";
import type { Repo } from "#src/repo.ts";
import { listSourceFiles, type SourceFile } from "#src/sources.ts";
import type { Violation } from "#src/types.ts";

/**
 * Something product code must not contain. A pattern matches code tokens (with comments and
 * string contents removed), module references, or both.
 */
export interface BannedPattern {
  readonly rule: string;
  readonly message: string;
  /** Workspace folders the ban does not apply to, for example `packages/llm`. */
  readonly exempt?: readonly string[];
  /** A token in code. Must have the `g` flag. */
  readonly token?: RegExp;
  /** A module reference that is banned. */
  readonly ref?: (ref: ImportRef) => boolean;
}

/** Matches a module name with or without the `node:` prefix. */
export function nodeModule(...names: string[]): (ref: ImportRef) => boolean {
  const banned = new Set(names.flatMap((name) => [name, `node:${name}`]));
  return (ref) => ref.specifier !== null && banned.has(ref.specifier);
}

function fileViolations(file: SourceFile, patterns: readonly BannedPattern[]): Violation[] {
  const active = patterns.filter((p) => !p.exempt?.includes(file.workspace));
  if (active.length === 0) return [];
  const { bare } = lex(file.text);
  const refs = extractImports(file.text);
  const violations: Violation[] = [];
  const add = (pattern: BannedPattern, line: number) =>
    violations.push({ file: file.path, line, rule: pattern.rule, message: pattern.message });

  for (const pattern of active) {
    if (pattern.token) {
      for (const m of bare.matchAll(pattern.token)) add(pattern, lineAt(file.text, m.index));
    }
    const refMatches = pattern.ref;
    if (refMatches) {
      for (const ref of refs.filter(refMatches)) add(pattern, ref.line);
    }
  }
  return violations.sort((a, b) => a.line - b.line);
}

/** Scans every product source file (packages and apps, `src` only) for the banned patterns. */
export function scanBanned(repo: Repo, patterns: readonly BannedPattern[]): Violation[] {
  return listSourceFiles(repo, ["src"]).flatMap((file) => fileViolations(file, patterns));
}
