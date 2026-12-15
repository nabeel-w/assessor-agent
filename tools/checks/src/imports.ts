import { lex, lineAt, type SourceViews } from "#src/lexer.ts";

/** How a module is referenced. */
export type ImportKind = "static" | "side-effect" | "dynamic" | "require";

/** One module reference. `specifier` is null for a dynamic import or require of a computed path. */
export interface ImportRef {
  readonly kind: ImportKind;
  readonly specifier: string | null;
  readonly line: number;
}

const STATIC = /\b(?:import|export)\b[^;'"`]*?\bfrom\s*(['"])([^'"\n]*)\1/g;
const SIDE_EFFECT = /\bimport\s*(['"])([^'"\n]*)\1/g;
const CALL = /\b(import|require)\s*\(/g;
const LITERAL_ARG = /^\s*(?:(['"])([^'"\n]*)\1|`([^`$]*)`)\s*[,)]/;

/** True if `keyword` at `index` is real code, not text inside a string or comment. */
function isCode(views: SourceViews, index: number, keyword: string): boolean {
  return views.bare.startsWith(keyword, index);
}

/** Every module reference in a source file, in source order. */
export function extractImports(source: string): ImportRef[] {
  const views = lex(source);
  const refs: { index: number; ref: ImportRef }[] = [];
  const add = (index: number, kind: ImportKind, specifier: string | null) =>
    refs.push({ index, ref: { kind, specifier, line: lineAt(source, index) } });

  for (const m of views.code.matchAll(STATIC)) {
    const keyword = m[0].startsWith("import") ? "import" : "export";
    if (isCode(views, m.index, keyword)) add(m.index, "static", m[2] ?? "");
  }
  for (const m of views.code.matchAll(SIDE_EFFECT)) {
    if (isCode(views, m.index, "import")) add(m.index, "side-effect", m[2] ?? "");
  }
  for (const m of views.code.matchAll(CALL)) {
    const keyword = m[1] as "import" | "require";
    if (!isCode(views, m.index, keyword)) continue;
    if (views.code[m.index - 1] === ".") continue;
    const arg = LITERAL_ARG.exec(views.code.slice(m.index + m[0].length));
    const kind = keyword === "import" ? "dynamic" : "require";
    add(m.index, kind, arg ? (arg[2] ?? arg[3] ?? "") : null);
  }
  return refs.sort((a, b) => a.index - b.index).map((r) => r.ref);
}
