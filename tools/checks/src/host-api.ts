import type { ImportRef } from "#src/imports.ts";
import { lineAt, type SourceViews } from "#src/lexer.ts";

/**
 * A runtime object whose properties reach refused APIs: `Bun` (sockets, servers, spawn, plugins,
 * the keychain), `process` (bindings, native addons) and `globalThis` (fetch, eval, Worker).
 */
export type Host = "Bun" | "process" | "globalThis";

/** One property read from a host: `serve` in `Bun.serve`, `const { serve } = Bun` and so on. */
export interface HostApiUse {
  readonly host: Host;
  /** The property name, or `*` when every property is handed on (`export * as B from "bun"`). */
  readonly name: string;
  readonly line: number;
}

/**
 * A use of a host that hides which property is reached: an alias, an argument, a computed key,
 * a spread, a dynamic import of its module handled as a promise.
 */
export interface HostEscape {
  readonly host: Host;
  readonly line: number;
}

export interface HostReport {
  readonly uses: readonly HostApiUse[];
  readonly escapes: readonly HostEscape[];
}

const HOSTS: readonly Host[] = ["Bun", "process", "globalThis"];
const IDENTIFIER = /^[A-Za-z_$][\w$]*/;
const NAME = String.raw`[A-Za-z_$][\w$]*`;
/** Names of the global object. `window`, `self` and `global` are often local names too. */
const GLOBAL_NAMES = ["globalThis", "window", "self", "global"];
const MEMBER_ONLY = new Set(["window", "self", "global"]);
const GLOBAL_PREFIX = String.raw`(?<![\w$.])(?:${GLOBAL_NAMES.join("|")})\s*\??\.\s*`;

const GLOBALS: Readonly<Record<Host, readonly string[]>> = {
  Bun: ["Bun"],
  process: ["process"],
  globalThis: GLOBAL_NAMES,
};

/** Modules whose bindings stand for the host itself. */
const MODULES: Readonly<Record<Host, readonly string[]>> = {
  Bun: ["bun"],
  process: ["process", "node:process"],
  globalThis: [],
};

const escapeName = (name: string) => name.replace(/\$/g, "\\$");

/** A reference to one of `names`: bare, spread, or as a property of the global object. */
const refSource = (names: readonly string[]) =>
  String.raw`(?:(?<![\w$.])|(?<=\.\.\.)|(?<=${GLOBAL_PREFIX}))(?:${names.map(escapeName).join("|")})(?![\w$])`;

/** `require("m")`, `import("m")` or `import.meta.require("m")` for one of the modules. */
const moduleSource = (modules: readonly string[]) =>
  String.raw`(?:(import)\s*\.\s*meta\s*\??\.\s*)?(require|import)\s*\(\s*(['"\x60])(?:${modules.join("|")})\3\s*\)`;

/** True if the text at `index` in the code view is code, not inside a string or comment. */
const isCode = (views: SourceViews, index: number, text: string) =>
  views.bare.startsWith(IDENTIFIER.exec(text)?.[0] ?? "", index);

const before = (text: string, index: number) => text.slice(Math.max(0, index - 80), index);

/** `const X = ` (or `let`, `var`) just before an index. */
const DECLARED = new RegExp(String.raw`\b(?:const|let|var)\s+(${NAME})\s*=\s*$`);
const DECLARED_AWAITED = new RegExp(String.raw`\b(?:const|let|var)\s+(${NAME})\s*=\s*await\s+$`);
/** The end of a destructuring pattern, `} =`, just before an index. */
const PATTERN_END = /\}\s*=\s*$/;
const PATTERN_END_AWAITED = /\}\s*=\s*await\s+$/;
const MEMBER_AFTER = new RegExp(String.raw`^\s*\??\.\s*(${NAME})`);
/** `(await import("bun")).name`: the group's start before the call, its end and a name after. */
const AWAITED_GROUP = /\(\s*await\s+$/;
const AWAITED_MEMBER = new RegExp(String.raw`^\s*\)\s*\??\.\s*(${NAME})`);
/** Places where a name is bound or used as a type or key, not passed on as a value. */
const BINDING_BEFORE = /\b(?:const|let|var|as|import|function|class|typeof)\s+$/;

/** The start of the brace that `close` ends, in a view where strings and comments are blank. */
function openingBrace(bare: string, close: number): number {
  let depth = 0;
  for (let k = close; k >= 0; k--) {
    if (bare[k] === "}") depth++;
    if (bare[k] === "{" && --depth === 0) return k;
  }
  return -1;
}

/** The top-level entries of a pattern's body, split at commas outside nested brackets. */
function entries(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let k = 0; k < body.length; k++) {
    const ch = body[k] as string;
    if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    else if (ch === "," && depth === 0) {
      out.push(body.slice(start, k));
      start = k + 1;
    }
  }
  out.push(body.slice(start));
  return out.map((entry) => entry.trim()).filter((entry) => entry.length > 0);
}

/**
 * The property names a destructuring pattern reads (`{ a, b: c, "d": e, f: { g } }` reads a, b,
 * d and f), or undefined if it hides one (`...rest`, `[key]`).
 */
function patternNames(views: SourceViews, patternEnd: number): string[] | undefined {
  const close = views.bare.lastIndexOf("}", patternEnd);
  const open = openingBrace(views.bare, close);
  if (open === -1) return undefined;
  const names: string[] = [];
  for (const entry of entries(views.code.slice(open + 1, close))) {
    const key = /^(['"])([^'"]*)\1/.exec(entry)?.[2] ?? IDENTIFIER.exec(entry)?.[0];
    if (key === undefined || entry.startsWith("...")) return undefined;
    names.push(key);
  }
  return names;
}

/** Everything read from, or hiding, one host in a file. */
class HostScan {
  readonly uses: HostApiUse[] = [];
  readonly escapes: HostEscape[] = [];
  readonly aliases: Set<string>;

  constructor(
    readonly host: Host,
    readonly source: string,
    readonly views: SourceViews,
    readonly refs: readonly ImportRef[],
  ) {
    this.aliases = new Set(GLOBALS[host]);
  }

  use(name: string, index: number): void {
    this.uses.push({ host: this.host, name, line: lineAt(this.source, index) });
  }

  escape(index: number): void {
    this.escapes.push({ host: this.host, line: lineAt(this.source, index) });
  }

  /** Destructuring that ends just before `index`: its names are uses, or the whole is an escape. */
  destructured(index: number, end: number): void {
    const names = patternNames(this.views, end);
    if (names === undefined) this.escape(index);
    else for (const name of names) this.use(name, index);
  }

  run(): void {
    this.moduleImports();
    this.moduleCalls();
    this.collectAliases();
    this.references();
  }

  /** Names imported or re-exported from the host's module, and bindings of the whole module. */
  private moduleImports(): void {
    for (const ref of this.refs) {
      if (ref.specifier === null || !MODULES[this.host].includes(ref.specifier)) continue;
      if (ref.namespace !== undefined) this.aliases.add(ref.namespace);
      for (const name of ref.names ?? []) {
        // `import { default as B }` binds the whole module, like `import B`.
        this.uses.push({ host: this.host, name: name === "default" ? "*" : name, line: ref.line });
      }
    }
  }

  /**
   * `require("bun")` and `import("bun")`: a binding (`const B = await import("bun")`), a
   * destructuring, or one property read off it are fine; anything else hands the module on.
   */
  private moduleCalls(): void {
    const modules = MODULES[this.host];
    if (modules.length === 0) return;
    for (const m of this.views.code.matchAll(new RegExp(moduleSource(modules), "g"))) {
      if (!isCode(this.views, m.index, m[0])) continue;
      // A dynamic import is a promise: only its awaited value is the module.
      const promise = m[2] === "import" && m[1] === undefined;
      const prior = before(this.views.bare, m.index);
      const after = this.views.bare.slice(m.index + m[0].length);
      const alias =
        DECLARED_AWAITED.exec(prior)?.[1] ?? (promise ? undefined : DECLARED.exec(prior)?.[1]);
      const destructured = PATTERN_END_AWAITED.test(prior) || (!promise && PATTERN_END.test(prior));
      const awaitedMember = AWAITED_GROUP.test(prior) ? AWAITED_MEMBER.exec(after)?.[1] : undefined;
      const member = promise ? awaitedMember : MEMBER_AFTER.exec(after)?.[1];
      if (alias !== undefined) this.aliases.add(alias);
      else if (destructured) this.destructured(m.index, m.index - 1);
      else if (member !== undefined) this.use(member, m.index);
      else this.escape(m.index);
    }
  }

  /** `const B = Bun`, `const g = globalThis` and so on, followed through each other. */
  private collectAliases(): void {
    for (let size = -1; size !== this.aliases.size; ) {
      size = this.aliases.size;
      const pattern = new RegExp(
        String.raw`\b(?:const|let|var)\s+(${NAME})\s*=\s*${refSource([...this.aliases])}\s*(?=[;,)\n]|$)`,
        "g",
      );
      for (const m of this.views.bare.matchAll(pattern)) this.aliases.add(m[1] as string);
    }
  }

  /** Every reference to the host or an alias: a property read, a destructuring or an escape. */
  private references(): void {
    const { bare } = this.views;
    for (const m of bare.matchAll(new RegExp(refSource([...this.aliases]), "g"))) {
      const after = bare.slice(m.index + m[0].length);
      const prior = before(bare, m.index);
      const member = MEMBER_AFTER.exec(after);
      if (member !== null) {
        this.use(member[1] as string, m.index);
      } else if (PATTERN_END.test(prior) || PATTERN_END_AWAITED.test(prior)) {
        this.destructured(m.index, m.index - 1);
      } else if (!this.passesOver(m[0], prior, after)) {
        this.escape(m.index);
      }
    }
  }

  /** True where a reference does not hand the host on: a binding, a key or `typeof`. */
  private passesOver(name: string, prior: string, after: string): boolean {
    if (MEMBER_ONLY.has(name)) return true;
    if (BINDING_BEFORE.test(prior)) return true;
    if (/^\s*=(?![=>])/.test(after)) return true;
    // An object key or type member (`{ Bun: x }`), but not the middle of `c ? Bun : x`.
    return /^\s*\??\s*:/.test(after) && !/\?\s*$/.test(prior);
  }
}

/** What each host gives up in one file: the properties read and the uses that hide them. */
export function hostApiReport(
  source: string,
  views: SourceViews,
  refs: readonly ImportRef[],
): HostReport {
  const scans = HOSTS.map((host) => new HostScan(host, source, views, refs));
  for (const scan of scans) scan.run();
  return {
    uses: scans.flatMap((scan) => scan.uses),
    escapes: scans.flatMap((scan) => scan.escapes),
  };
}
