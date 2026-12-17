import type { ImportRef } from "#src/imports.ts";
import { lineAt, type SourceViews } from "#src/lexer.ts";

/** One use of a named Bun API, such as `connect` in `Bun.connect` or `import { connect } from "bun"`. */
export interface BunApiUse {
  /** The API name, or `*` for namespace-wide exposure (`export * from "bun"`, `Object.values(Bun)`, etc.). */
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

/** Local names that stand for the Bun API: the global, bindings of "bun", and `const B = Bun` aliases. */
function bunAliases(views: SourceViews, refs: readonly ImportRef[]): string[] {
  const names = new Set(["Bun"]);
  for (const ref of refs) {
    if (ref.specifier === "bun" && ref.namespace !== undefined) names.add(ref.namespace);
  }
  for (const m of views.code.matchAll(BUN_MODULE_BINDING)) {
    if (isCode(views, m.index, m[0]) && m[1] !== undefined) names.add(m[1]);
  }
  // Propagate `const B = Bun`, `const B = globalThis.Bun`, and chained aliases `const C = B`.
  let changed = true;
  while (changed) {
    changed = false;
    const current = [...names].map(escapeName).join("|");
    const aliasAssign = new RegExp(
      String.raw`\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:(?:globalThis|window|self)\s*\??\.\s*)?(?:${current})\b`,
      "g",
    );
    for (const m of views.bare.matchAll(aliasAssign)) {
      if (m[1] !== undefined && !names.has(m[1])) {
        names.add(m[1]);
        changed = true;
      }
    }
  }
  return [...names];
}

/** Extracts top-level property names from a destructuring body (respecting nested `{ ... }`). */
function destructuredNames(pattern: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "{" || ch === "[" || ch === "(") depth++;
    else if (ch === "}" || ch === "]" || ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      parts.push(pattern.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(pattern.slice(start));
  return parts
    .map((item) => IDENTIFIER.exec(item.trim())?.[0])
    .filter((name): name is string => name !== undefined);
}

/** Finds balanced `{ ... }` content starting at `openBraceIndex` (returns inner slice or undefined). */
function readBalancedBraces(text: string, openBraceIndex: number): string | undefined {
  if (text[openBraceIndex] !== "{") return undefined;
  let depth = 0;
  for (let i = openBraceIndex; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") {
      depth--;
      if (depth === 0) return text.slice(openBraceIndex + 1, i);
    }
  }
  return undefined;
}

/**
 * Every use of a named Bun API in a file: `Bun.x`, `Bun?.x`, `Bun["x"]`, aliased `const B = Bun`,
 * `require("bun").x`, `(await import("bun")).x`, `import("bun").then(...)`, `Object.values(Bun)`,
 * `export * as B from "bun"`, and destructuring (including nested destructuring) from any of these.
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

  // Direct member access on `require("bun").x` or `(await import("bun")).x`.
  const directModuleMember = new RegExp(
    String.raw`(?:\(\s*(?:await\s+)?${BUN_MODULE}\s*\)|${BUN_MODULE.replace("\\1", "\\2")})\s*\??\.\s*([A-Za-z_$][\w$]*)`,
    "g",
  );
  for (const m of views.code.matchAll(directModuleMember)) {
    if (!views.bare.startsWith("(", m.index) && !isCode(views, m.index, m[0])) continue;
    const prop = m[3] as string;
    const line = lineAt(source, m.index);
    // `import("bun").then(...)` exposes the whole module namespace to the callback.
    uses.push({ name: prop === "then" ? "*" : prop, line });
  }

  // Namespace reflection (`Object.values(Bun)`, `Object.keys(B)`, `Object.entries(Bun)`, etc.).
  const objectReflect = new RegExp(
    String.raw`\bObject\s*\.\s*(?:values|keys|entries|getOwnPropertyNames|getOwnPropertyDescriptors)\s*\(\s*(?:(?:globalThis|window|self)\s*\??\.\s*)?(?:${aliases})\s*\)`,
    "g",
  );
  for (const m of views.bare.matchAll(objectReflect)) {
    uses.push({ name: "*", line: lineAt(source, m.index) });
  }

  // `export * as B from "bun"` (re-exports the entire "bun" namespace).
  const exportStarAs = /\bexport\s+\*\s+as\s+[A-Za-z_$][\w$]*\s+from\s+(['"`])bun\1/g;
  for (const m of views.code.matchAll(exportStarAs)) {
    uses.push({ name: "*", line: lineAt(source, m.index) });
  }

  // Destructuring (including nested destructuring) from any alias or module expression.
  const sourceExpr = String.raw`(?:(?:globalThis|window|self)\s*\??\.\s*)?(?:${aliases})\b|${BUN_MODULE}`;
  const destructureStart = /\b(?:const|let|var)\s*\{/g;
  const sourceRe = new RegExp(String.raw`^\s*=\s*(?:await\s+)?(?:${sourceExpr})`);
  for (const m of views.code.matchAll(destructureStart)) {
    if (!isCode(views, m.index, m[0])) continue;
    const braceIdx = m.index + m[0].length - 1;
    const inner = readBalancedBraces(views.code, braceIdx);
    if (inner === undefined) continue;
    const afterBrace = views.code.slice(braceIdx + inner.length + 2);
    if (!sourceRe.test(afterBrace)) continue;
    const line = lineAt(source, m.index);
    for (const name of destructuredNames(inner)) uses.push({ name, line });
  }
  return uses;
}
