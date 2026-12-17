import type { ImportRef } from "#src/imports.ts";
import { lineAt, type SourceViews } from "#src/lexer.ts";

/** One use of a named Bun API, such as `connect` in `Bun.connect` or `import { connect } from "bun"`. */
export interface BunApiUse {
  /** The API name, or `*` for `export * from "bun"`. */
  readonly name: string;
  readonly line: number;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*/;
/** `require("bun")`, `import("bun")` or `import.meta.require("bun")`. */
const BUN_MODULE = String.raw`(?:import\s*\.\s*meta\s*\??\.\s*)?(?:require|import)\s*\(\s*(['"\x60])bun\1\s*\)`;
const BUN_MODULE_BINDING = new RegExp(
  String.raw`\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?${BUN_MODULE.replace("\\1", "\\2")}`,
  "g",
);

const escapeName = (name: string) => name.replace(/\$/g, "\\$");

/** True if the declaration keyword at `index` is code, not text in a string or comment. */
const isCode = (views: SourceViews, index: number, text: string) =>
  views.bare.startsWith(IDENTIFIER.exec(text)?.[0] ?? "", index);

/** Local names that stand for the Bun API: the global, and bindings of the "bun" module. */
function bunAliases(views: SourceViews, refs: readonly ImportRef[]): string[] {
  const names = new Set(["Bun"]);
  for (const ref of refs) {
    if (ref.specifier === "bun" && ref.namespace !== undefined) names.add(ref.namespace);
  }
  for (const m of views.code.matchAll(BUN_MODULE_BINDING)) {
    if (isCode(views, m.index, m[0]) && m[1] !== undefined) names.add(m[1]);
  }
  return [...names];
}

/** The property names a destructuring pattern such as `{ a, b: c, d = 1 }` reads. */
function destructuredNames(pattern: string): string[] {
  return pattern
    .split(",")
    .map((item) => IDENTIFIER.exec(item.trim())?.[0])
    .filter((name): name is string => name !== undefined);
}

/**
 * Every use of a named Bun API in a file: `Bun.x`, `Bun?.x`, `Bun["x"]` (the lexer reads it as
 * `Bun.x`), the same on a namespace or default import of "bun" or on `require("bun")`, names
 * imported or re-exported from "bun", and names destructured from any of these.
 */
export function bunApiUses(
  source: string,
  views: SourceViews,
  refs: readonly ImportRef[],
): BunApiUse[] {
  const uses: BunApiUse[] = [];
  for (const ref of refs) {
    if (ref.specifier !== "bun") continue;
    for (const name of ref.names ?? []) uses.push({ name, line: ref.line });
  }
  const aliases = bunAliases(views, refs).map(escapeName).join("|");
  const member = new RegExp(String.raw`(?<![\w$])(?:${aliases})\s*\??\.\s*([A-Za-z_$][\w$]*)`, "g");
  for (const m of views.bare.matchAll(member)) {
    uses.push({ name: m[1] as string, line: lineAt(source, m.index) });
  }
  const sourceExpr = String.raw`(?:(?:globalThis|window|self)\s*\??\.\s*)?(?:${aliases})\b|${BUN_MODULE.replace("\\1", "\\2")}`;
  const destructure = new RegExp(
    String.raw`\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*(?:await\s+)?(?:${sourceExpr})`,
    "g",
  );
  for (const m of views.code.matchAll(destructure)) {
    if (!isCode(views, m.index, m[0])) continue;
    const line = lineAt(source, m.index);
    for (const name of destructuredNames(m[1] ?? "")) uses.push({ name, line });
  }
  return uses;
}
