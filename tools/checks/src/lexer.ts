/**
 * Two views of a JavaScript or TypeScript source, both the same length as the input with
 * newlines kept, so an index in either view is an index in the original file.
 */
export interface SourceViews {
  /** Comments blanked; strings, templates and regex literals intact. Used to read import specifiers. */
  readonly code: string;
  /**
   * Comments and the contents of strings, templates, regex literals, and JSX text blanked. Used to
   * match code tokens. Member access by a string literal (`Bun["connect"]`) reads as dot access
   * (`Bun.connect   `), so token patterns cover both forms.
   */
  readonly bare: string;
}

export interface LexOptions {
  /** Enable JSX tag and text scanning (for `.tsx` and `.jsx` files). */
  readonly jsx?: boolean;
}

const REGEX_AFTER_CHAR = new Set([..."(,=:[!&|?{};*%<>~^"]);
const REGEX_AFTER_WORD =
  /\b(?:return|typeof|case|do|else|in|of|new|delete|void|throw|instanceof|yield|await)$/;

const blank = (ch: string) => (ch === "\n" ? "\n" : " ");

/** True if a `/` after the code emitted so far starts a regex literal rather than a division. */
function startsRegex(codeSoFar: readonly string[]): boolean {
  let k = codeSoFar.length - 1;
  while (k >= 0 && /\s/.test(codeSoFar[k] as string)) k--;
  const last = codeSoFar[k];
  if (last === undefined) return true;
  if (last === "+" || last === "-") {
    // Postfix `i++ / 2` or `i-- / 2` is division; unary/binary `+` or `-` can precede a regex.
    return codeSoFar[k - 1] !== last;
  }
  if (REGEX_AFTER_CHAR.has(last)) return true;
  return REGEX_AFTER_WORD.test(codeSoFar.slice(Math.max(0, k - 11), k + 1).join(""));
}

/** True if `<` at the current position can start a JSX element or fragment rather than `<` comparison. */
function startsJsx(codeSoFar: readonly string[], source: string, idx: number): boolean {
  const after = source[idx + 1] ?? "";
  if (!/[A-Za-z_>/]/.test(after)) return false;
  if (after === "/") return true;
  return startsRegex(codeSoFar) || codeSoFar[codeSoFar.length - 1] === ">";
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

/** Splits a source file into the two views. Tolerates unterminated literals at end of file. */
export function lex(source: string, options: LexOptions = {}): SourceViews {
  const code: string[] = [];
  const bare: string[] = [];
  /** Brace depth inside each open `${ ... }` template expression. */
  const templates: number[] = [];
  /** Stack of active contexts: "jsx-text" when inside JSX children, or number brace depth for JSX `{expr}`. */
  const jsxStack: Array<"jsx-text" | number> = [];
  const isJsx = options.jsx ?? false;
  let i = 0;

  const emit = (ch: string, keepInCode: boolean, keepInBare: boolean) => {
    code.push(keepInCode ? ch : blank(ch));
    bare.push(keepInBare ? ch : blank(ch));
    i++;
  };

  /** Copies a quoted string body up to and including the closing quote. */
  const quoted = (quote: string) => {
    emit(quote, true, true);
    while (i < source.length && source[i] !== quote && source[i] !== "\n") {
      if (source[i] === "\\" && i + 1 < source.length) emit(source[i] as string, true, false);
      emit(source[i] as string, true, false);
    }
    if (i < source.length) emit(source[i] as string, true, true);
  };

  /** Copies template text up to the closing backtick or the next `${`. */
  const templateText = () => {
    while (i < source.length) {
      const ch = source[i] as string;
      if (ch === "`") return emit(ch, true, true);
      if (ch === "$" && source[i + 1] === "{") {
        emit("$", true, true);
        emit("{", true, true);
        templates.push(0);
        return;
      }
      if (ch === "\\" && i + 1 < source.length) emit(ch, true, false);
      emit(source[i] as string, true, false);
    }
  };

  const regex = () => {
    emit("/", true, true);
    let inClass = false;
    while (i < source.length && source[i] !== "\n") {
      const ch = source[i] as string;
      if (ch === "/" && !inClass) return emit(ch, true, true);
      if (ch === "\\" && i + 1 < source.length) emit(source[i] as string, true, false);
      else if (ch === "[") inClass = true;
      else if (ch === "]") inClass = false;
      emit(source[i] as string, true, false);
    }
  };

  /** Scans a JSX opening `<Tag ...>` or closing `</Tag>` tag; pushes `"jsx-text"` if not self-closing. */
  const jsxTag = () => {
    const isClosing = source[i + 1] === "/";
    emit("<", true, true);
    if (isClosing) emit("/", true, true);
    let attrBraceDepth = 0;
    while (i < source.length) {
      const ch = source[i] as string;
      if (ch === "'" || ch === '"') {
        quoted(ch);
        continue;
      }
      if (ch === "`") {
        emit(ch, true, true);
        templateText();
        continue;
      }
      if (ch === "{") {
        attrBraceDepth++;
        emit(ch, true, true);
        continue;
      }
      if (ch === "}" && attrBraceDepth > 0) {
        attrBraceDepth--;
        emit(ch, true, true);
        continue;
      }
      if (attrBraceDepth === 0 && ch === "/" && source[i + 1] === ">") {
        emit("/", true, true);
        emit(">", true, true);
        return;
      }
      if (attrBraceDepth === 0 && ch === ">") {
        emit(">", true, true);
        if (isClosing) {
          if (jsxStack[jsxStack.length - 1] === "jsx-text") jsxStack.pop();
        } else {
          jsxStack.push("jsx-text");
        }
        return;
      }
      emit(ch, true, true);
    }
  };

  while (i < source.length) {
    const ch = source[i] as string;
    const next = source[i + 1];

    if (isJsx && jsxStack[jsxStack.length - 1] === "jsx-text") {
      if (ch === "<" && (next === "/" || /[A-Za-z_>]/.test(next ?? ""))) {
        jsxTag();
        continue;
      }
      if (ch === "{") {
        jsxStack.push(0);
        emit(ch, true, true);
        continue;
      }
      // Blank JSX text in `bare` so prose, banned words, or lone backticks never trigger token rules.
      emit(ch, true, false);
      continue;
    }

    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") emit(source[i] as string, false, false);
    } else if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end === -1 ? source.length : end + 2;
      while (i < stop) emit(source[i] as string, false, false);
    } else if (ch === "'" || ch === '"') {
      quoted(ch);
    } else if (ch === "`") {
      emit(ch, true, true);
      templateText();
    } else if (ch === "/" && startsRegex(code)) {
      regex();
    } else if (isJsx && ch === "<" && startsJsx(code, source, i)) {
      jsxTag();
    } else if (isJsx && typeof jsxStack[jsxStack.length - 1] === "number" && (ch === "{" || ch === "}")) {
      const depth = jsxStack.pop() as number;
      if (ch === "{") {
        jsxStack.push(depth + 1);
        emit(ch, true, true);
      } else if (depth > 0) {
        jsxStack.push(depth - 1);
        emit(ch, true, true);
      } else {
        emit(ch, true, true);
      }
    } else if (templates.length > 0 && (ch === "{" || ch === "}")) {
      const depth = templates.pop() as number;
      if (ch === "{") templates.push(depth + 1);
      else if (depth > 0) templates.push(depth - 1);
      emit(ch, true, true);
      if (ch === "}" && depth === 0) templateText();
    } else {
      emit(ch, true, true);
    }
  }
  const codeText = code.join("");
  return { code: codeText, bare: dotStringMembers(codeText, bare.join("")) };
}

/** 1-based line number of a character index. */
export function lineAt(text: string, index: number): number {
  let line = 1;
  for (let k = 0; k < index && k < text.length; k++) if (text[k] === "\n") line++;
  return line;
}
