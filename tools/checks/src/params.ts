const OPENERS = "([{";
const CLOSERS = ")]}";
/** After a parameter list: an optional return type, then an arrow or a function body. */
const AFTER_PARAMETERS = /^\s*(?::[^;=]*?)?(?:=>|\{)/;
/** Statements whose parentheses hold a condition, not bindings. */
const CONDITION_KEYWORD = /\b(?:if|while|switch|with)\s*$/;

/** The bracket that encloses `index`, in a view where strings and comments are blank. */
function enclosing(bare: string, index: number): number {
  let depth = 0;
  for (let k = index - 1; k >= 0; k--) {
    const ch = bare[k] as string;
    if (CLOSERS.includes(ch)) depth++;
    else if (OPENERS.includes(ch) && --depth < 0) return k;
  }
  return -1;
}

/** The bracket that closes the one opened at `open`, or -1. */
function closing(bare: string, open: number): number {
  let depth = 0;
  for (let k = open; k < bare.length; k++) {
    const ch = bare[k] as string;
    if (OPENERS.includes(ch)) depth++;
    else if (CLOSERS.includes(ch) && --depth === 0) return k;
  }
  return -1;
}

/** The parameter list and body of a function, as indexes into the bare view. */
interface ParameterScope {
  readonly start: number;
  readonly end: number;
}

/**
 * The scope of the shorthand binding at `index` (of `length` characters) in a destructured
 * parameter, such as `fetch` in `({ fetch }) => …` or `function f({ log, fetch = f0 }) {}`:
 * from the parameter list to the end of the function's body. Undefined if it is not one.
 */
function parameterScope(bare: string, index: number, length: number): ParameterScope | undefined {
  const before = bare.slice(0, index).trimEnd();
  const after = bare.slice(index + length).trimStart();
  if (!/[{,]$/.test(before) || !/^(?:[,}]|=(?![=>]))/.test(after)) return undefined;
  for (let open = enclosing(bare, index); open !== -1; open = enclosing(bare, open)) {
    const ch = bare[open];
    if (ch === "(") {
      const close = closing(bare, open);
      if (close === -1 || CONDITION_KEYWORD.test(bare.slice(0, open))) return undefined;
      const head = AFTER_PARAMETERS.exec(bare.slice(close + 1));
      if (head === null) return undefined;
      return { start: open, end: bodyEnd(bare, close + 1 + head[0].length) };
    }
    if (ch !== "{" && ch !== "[") return undefined;
  }
  return undefined;
}

/**
 * The end of a function body that starts at `from`, just after `=>` or a block's `{`: the
 * block's closing brace, or for an expression body the first `;`, `,` or closer outside it.
 */
function bodyEnd(bare: string, from: number): number {
  let brace = -1;
  if (bare[from - 1] === "{") brace = from - 1;
  else if (/^\s*\{/.test(bare.slice(from))) brace = bare.indexOf("{", from);
  if (brace !== -1) {
    const close = closing(bare, brace);
    return close === -1 ? bare.length : close;
  }
  let depth = 0;
  for (let k = from; k < bare.length; k++) {
    const ch = bare[k] as string;
    if (OPENERS.includes(ch)) depth++;
    else if (CLOSERS.includes(ch) && --depth < 0) return k;
    else if ((ch === ";" || ch === ",") && depth === 0) return k;
  }
  return bare.length;
}

/** Every place `word` is written as a whole name, not a property. */
function* wordsLike(bare: string, word: string): Generator<number> {
  const escaped = word.replace(/\$/g, "\\$");
  for (const m of bare.matchAll(new RegExp(String.raw`(?<![\w$.])${escaped}(?![\w$])`, "g"))) {
    yield m.index;
  }
}

/**
 * True if the name at `index` (of `length` characters) is a destructured parameter or a use of
 * one inside its function: a local name taken from the argument, not the global of that name.
 */
export function inParameterScope(bare: string, index: number, length: number): boolean {
  const word = bare.slice(index, index + length);
  if (!/^[A-Za-z_$][\w$]*$/.test(word)) return false;
  for (const at of wordsLike(bare, word)) {
    const scope = parameterScope(bare, at, length);
    if (scope !== undefined && scope.start <= index && index <= scope.end) return true;
  }
  return false;
}
