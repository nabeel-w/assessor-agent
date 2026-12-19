import { type LexOptions, lex, lineAt, type SourceViews } from "#src/lexer.ts";

/** How a module is referenced. */
export type ImportKind = "static" | "side-effect" | "dynamic" | "require";

/** One module reference. `specifier` is null for a dynamic import or require of a computed path. */
export interface ImportRef {
  readonly kind: ImportKind;
  readonly specifier: string | null;
  readonly line: number;
  /**
   * Static imports and re-exports only: the exported names brought in (`a` for `{ a as b }`),
   * or `*` for `export * from`.
   */
  readonly names?: readonly string[];
  /** The local name bound to the whole module: `B` in `import * as B` or `import B`. */
  readonly namespace?: string;
}

const STATIC = /\b(?:import|export)\b([^;'"`]*?)\bfrom\s*(['"])([^'"\n]*)\2/g;
const SIDE_EFFECT = /\bimport\s*(['"])([^'"\n]*)\1/g;
/** A call, matched in the bare view, so `import.meta["require"](` reads as `import.meta.require(`. */
const CALL = /\b(import|require)\s*(?:\?\.\s*)?\(/g;
/**
 * What may stand before `.require(` for it to load a module: `module`, `mainModule`
 * (`process.mainModule.require`) or `import.meta`.
 */
const REQUIRE_HOST = /(?:(?<![\w$.])module|\bmainModule|\bimport\s*\.\s*meta)\s*\??\.\s*$/;
const LITERAL_ARG = /^\s*(?:(['"])([^'"\n]*)\1|`([^`$]*)`)\s*[,)]/;
const IDENTIFIER = /^[A-Za-z_$][\w$]*/;

/** True if `keyword` at `index` is real code, not text inside a string or comment. */
function isCode(views: SourceViews, index: number, keyword: string): boolean {
  return views.bare.startsWith(keyword, index);
}

/**
 * A call is a method call (`loader.import(x)`) unless it is `module.require(x)`,
 * `process.mainModule.require(x)` or `import.meta.require(x)`, which load a module like
 * `require(x)`.
 */
function isMethodCall(bare: string, index: number, keyword: string): boolean {
  const before = bare.slice(Math.max(0, index - 40), index);
  if (!/\.\s*$/.test(before)) return false;
  return keyword !== "require" || !REQUIRE_HOST.test(before);
}

/** The names and namespace binding of an import or export clause such as `D, { a as b }`. */
function parseClause(clause: string): Pick<ImportRef, "names" | "namespace"> {
  const body = clause.replace(/^\s*(?:import|export)\s+(?:type\s+)?/, "");
  const braces = /\{([^}]*)\}/.exec(body);
  const names = (braces?.[1] ?? "")
    .split(",")
    .map((item) => item.trim().replace(/^type\s+/, ""))
    .map((item) => IDENTIFIER.exec(item)?.[0])
    .filter((name): name is string => name !== undefined);
  const star = /\*\s*(?:as\s+([A-Za-z_$][\w$]*))?/.exec(body);
  // `export * as B from` binds no local name: like `export * from`, it hands on every name.
  const reExport = clause.trimStart().startsWith("export");
  if (star && (star[1] === undefined || reExport)) names.push("*");
  const rest = body.replace(/\{[^}]*\}/, "").replace(/\*\s*as\s+[\w$]+/, "");
  const namespace = reExport ? undefined : (star?.[1] ?? IDENTIFIER.exec(rest.trim())?.[0]);
  return namespace === undefined ? { names } : { names, namespace };
}

/** Every module reference in a source file, in source order. */
export function extractImports(source: string, options: LexOptions = {}): ImportRef[] {
  const views = lex(source, options);
  const refs: { index: number; ref: ImportRef }[] = [];
  const add = (index: number, ref: Omit<ImportRef, "line">) =>
    refs.push({ index, ref: { ...ref, line: lineAt(source, index) } });

  for (const m of views.code.matchAll(STATIC)) {
    const keyword = m[0].startsWith("import") ? "import" : "export";
    if (!isCode(views, m.index, keyword)) continue;
    const clause = `${keyword}${m[1] ?? ""}`;
    add(m.index, { kind: "static", specifier: m[3] ?? "", ...parseClause(clause) });
  }
  for (const m of views.code.matchAll(SIDE_EFFECT)) {
    if (isCode(views, m.index, "import")) {
      add(m.index, { kind: "side-effect", specifier: m[2] ?? "" });
    }
  }
  for (const m of views.bare.matchAll(CALL)) {
    const keyword = m[1] as "import" | "require";
    if (isMethodCall(views.bare, m.index, keyword)) continue;
    const arg = LITERAL_ARG.exec(views.code.slice(m.index + m[0].length));
    const kind = keyword === "import" ? "dynamic" : "require";
    add(m.index, { kind, specifier: arg ? (arg[2] ?? arg[3] ?? "") : null });
  }
  return refs.sort((a, b) => a.index - b.index).map((r) => r.ref);
}
