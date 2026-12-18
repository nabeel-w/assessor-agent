/**
 * Two views of a JavaScript or TypeScript source, both the same length as the input with
 * newlines kept, so an index in either view is an index in the original file.
 */
export interface SourceViews {
  /** Comments blanked; strings, templates, regex literals and JSX text intact. Reads specifiers. */
  readonly code: string;
  /**
   * Comments and the contents of strings, templates, regex literals, JSX text and JSX attribute
   * names blanked. Used to match code tokens. Member access by a string literal (`Bun["connect"]`)
   * reads as dot access (`Bun.connect   `), so token patterns cover both forms.
   */
  readonly bare: string;
}

export interface LexOptions {
  /** Read JSX elements (`.tsx` and `.jsx` files): their text and attribute names are not code. */
  readonly jsx?: boolean;
}

const REGEX_AFTER_CHAR = new Set([..."(,=:[!&|?{};+-*%<>~^"]);
const REGEX_AFTER_WORD =
  /\b(?:return|typeof|case|do|else|in|of|new|delete|void|throw|instanceof|yield|await)$/;
const IDENTIFIER_START = /[A-Za-z_$]/;
const JSX_NAME_CHAR = /[\w$.:-]/;
/** `<`, an optional tag name and the character after it. */
const JSX_OPEN = /^<\s*([A-Za-z_$][\w$.:-]*)?([\s\S]?)/;
/** `<T extends U>`: a TypeScript type parameter, not a tag with an `extends` attribute. */
const TYPE_PARAMETER = /^<\s*[\w$.:-]+\s+extends\b/;
const JSX_CLOSE = /^<\s*\//;

const blank = (ch: string) => (ch === "\n" ? "\n" : " ");

/**
 * True if the code emitted so far ends where an expression starts, so a `/` opens a regex
 * literal and a `<` (in JSX files) an element, rather than an operator.
 */
function atExpressionStart(codeSoFar: readonly string[]): boolean {
  let k = codeSoFar.length - 1;
  while (k >= 0 && /\s/.test(codeSoFar[k] as string)) k--;
  const last = codeSoFar[k];
  if (last === undefined) return true;
  if ((last === "+" || last === "-") && codeSoFar[k - 1] === last) {
    // `i++ / 2`: a postfix increment or decrement ends a value.
    let j = k - 2;
    while (j >= 0 && /\s/.test(codeSoFar[j] as string)) j--;
    if (/[\w$)\]]/.test(codeSoFar[j] ?? "")) return false;
  }
  if (REGEX_AFTER_CHAR.has(last)) return true;
  return REGEX_AFTER_WORD.test(codeSoFar.slice(Math.max(0, k - 11), k + 1).join(""));
}

/** `[ "name" ]` with an identifier-like name, in any quote. */
const STRING_MEMBER = /\[\s*(['"`])([A-Za-z_$][\w$]*)\1\s*\]/g;

/** Rewrites `x["name"]` as `x.name` (padded to the same length) in the bare view. */
function dotStringMembers(code: string, bare: string): string {
  const out = bare.split("");
  for (const m of code.matchAll(STRING_MEMBER)) {
    if (bare[m.index] !== "[") continue;
    let k = m.index - 1;
    while (k >= 0 && /\s/.test(bare[k] as string)) k--;
    const last = bare[k] ?? "";
    const word = bare.slice(Math.max(0, k - 11), k + 1);
    if (!/[\w$)\].]/.test(last) || REGEX_AFTER_WORD.test(word)) continue;
    const name = m[2] as string;
    const access = last === "." ? name : `.${name}`;
    const replacement = access.padEnd(m[0].length, " ");
    for (let j = 0; j < replacement.length; j++) out[m.index + j] = replacement[j] as string;
  }
  return out.join("");
}

/** The lexer's state: the source, the position and both views emitted so far. */
class Scanner {
  readonly code: string[] = [];
  readonly bare: string[] = [];
  i = 0;

  constructor(
    readonly source: string,
    readonly jsx: boolean,
  ) {}

  get ch(): string {
    return this.source[this.i] ?? "";
  }

  get done(): boolean {
    return this.i >= this.source.length;
  }

  at(offset: number): string {
    return this.source[this.i + offset] ?? "";
  }

  ahead(length: number): string {
    return this.source.slice(this.i, this.i + length);
  }

  emit(keepInCode: boolean, keepInBare: boolean): void {
    const ch = this.ch;
    this.code.push(keepInCode ? ch : blank(ch));
    this.bare.push(keepInBare ? ch : blank(ch));
    this.i++;
  }

  /** Code up to an unmatched `}`, which is left for the caller, or the end of the file. */
  script(): void {
    let depth = 0;
    while (!this.done) {
      const ch = this.ch;
      const next = this.at(1);
      if (ch === "<" && this.jsx && atExpressionStart(this.code) && this.element()) continue;
      if (ch === "/" && next === "/") {
        while (!this.done && this.ch !== "\n") this.emit(false, false);
      } else if (ch === "/" && next === "*") {
        const end = this.source.indexOf("*/", this.i + 2);
        const stop = end === -1 ? this.source.length : end + 2;
        while (this.i < stop) this.emit(false, false);
      } else if (ch === "'" || ch === '"') {
        this.quoted(ch, true);
      } else if (ch === "`") {
        this.template();
      } else if (ch === "/" && atExpressionStart(this.code)) {
        this.regex();
      } else if (ch === "}" && depth === 0) {
        return;
      } else {
        if (ch === "{") depth++;
        if (ch === "}") depth--;
        this.emit(true, true);
      }
    }
  }

  /**
   * A quoted string up to and including the closing quote. A JSX attribute string (`escapes`
   * false) has no escapes and may span lines.
   */
  quoted(quote: string, escapes: boolean): void {
    this.emit(true, true);
    while (!this.done && this.ch !== quote && (!escapes || this.ch !== "\n")) {
      if (escapes && this.ch === "\\" && this.i + 1 < this.source.length) this.emit(true, false);
      this.emit(true, false);
    }
    if (!this.done) this.emit(true, true);
  }

  /** A template literal, with its `${ … }` expressions read as code. */
  template(): void {
    this.emit(true, true);
    while (!this.done) {
      const ch = this.ch;
      if (ch === "`") {
        this.emit(true, true);
        return;
      }
      if (ch === "$" && this.at(1) === "{") {
        this.emit(true, true);
        this.emit(true, true);
        this.script();
        if (!this.done) this.emit(true, true);
        continue;
      }
      if (ch === "\\" && this.i + 1 < this.source.length) this.emit(true, false);
      this.emit(true, false);
    }
  }

  regex(): void {
    this.emit(true, true);
    let inClass = false;
    while (!this.done && this.ch !== "\n") {
      const ch = this.ch;
      if (ch === "/" && !inClass) {
        this.emit(true, true);
        return;
      }
      if (ch === "\\" && this.i + 1 < this.source.length) this.emit(true, false);
      else if (ch === "[") inClass = true;
      else if (ch === "]") inClass = false;
      this.emit(true, false);
    }
  }

  /**
   * A JSX element or fragment starting at `<`. Returns false, having consumed nothing, when the
   * text is not one (a TypeScript generic such as `<T,>` or `<T extends U>`, or no closing tag
   * before the end of the file), so the `<` is read as an operator and no code is hidden.
   */
  element(): boolean {
    const mark = { i: this.i, length: this.code.length };
    if (this.tryElement()) return true;
    this.i = mark.i;
    this.code.length = mark.length;
    this.bare.length = mark.length;
    return false;
  }

  private tryElement(): boolean {
    const open = JSX_OPEN.exec(this.ahead(200));
    const name = open?.[1];
    const follow = open?.[2] ?? "";
    if (name === undefined ? follow !== ">" : !/[\s>/{]/.test(follow)) return false;
    if (TYPE_PARAMETER.test(this.ahead(200))) return false;
    this.emit(true, true);
    const selfClosing = this.tag();
    if (selfClosing === undefined) return false;
    return selfClosing || this.children();
  }

  /**
   * The rest of an opening tag after its `<`: true if it closes itself, false if children follow,
   * undefined if it is not a tag.
   */
  private tag(): boolean | undefined {
    while (!this.done && /\s/.test(this.ch)) this.emit(true, true);
    while (!this.done && JSX_NAME_CHAR.test(this.ch)) this.emit(true, true);
    while (!this.done) {
      const ch = this.ch;
      if (/\s/.test(ch) || ch === "=") {
        this.emit(true, true);
      } else if (ch === "/" && this.at(1) === ">") {
        this.emit(true, true);
        this.emit(true, true);
        return true;
      } else if (ch === ">") {
        this.emit(true, true);
        return false;
      } else if (ch === "{") {
        if (!this.container()) return undefined;
      } else if (ch === '"' || ch === "'") {
        this.quoted(ch, false);
      } else if (IDENTIFIER_START.test(ch)) {
        // An attribute name is a key, like an object key, not a value.
        while (!this.done && JSX_NAME_CHAR.test(this.ch)) this.emit(true, false);
      } else {
        return undefined;
      }
    }
    return undefined;
  }

  /** `{ … }` inside JSX: code up to the matching brace. False if the file ends first. */
  private container(): boolean {
    this.emit(true, true);
    this.script();
    if (this.done) return false;
    this.emit(true, true);
    return true;
  }

  /** Text and elements up to and including the closing tag. False if the file ends first. */
  private children(): boolean {
    while (!this.done) {
      const ch = this.ch;
      if (ch === "<" && JSX_CLOSE.test(this.ahead(40))) {
        while (!this.done && this.ch !== ">") this.emit(true, true);
        if (this.done) return false;
        this.emit(true, true);
        return true;
      }
      if (ch === "<") {
        if (!this.tryElement()) return false;
      } else if (ch === "{") {
        if (!this.container()) return false;
      } else {
        this.emit(true, false);
      }
    }
    return false;
  }
}

/** Splits a source file into the two views. Tolerates unterminated literals at end of file. */
export function lex(source: string, options: LexOptions = {}): SourceViews {
  const scanner = new Scanner(source, options.jsx === true);
  while (!scanner.done) {
    scanner.script();
    // An unmatched `}` at the top level: keep it and read on.
    if (!scanner.done) scanner.emit(true, true);
  }
  const codeText = scanner.code.join("");
  return { code: codeText, bare: dotStringMembers(codeText, scanner.bare.join("")) };
}

/** How to lex the file at `path`: JSX is read in `.jsx` and `.tsx` files only. */
export const lexOptionsFor = (path: string): LexOptions => ({ jsx: /\.[cm]?[jt]sx$/.test(path) });

/** 1-based line number of a character index. */
export function lineAt(text: string, index: number): number {
  let line = 1;
  for (let k = 0; k < index && k < text.length; k++) if (text[k] === "\n") line++;
  return line;
}
