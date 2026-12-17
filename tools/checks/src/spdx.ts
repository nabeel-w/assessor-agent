/**
 * A small SPDX licence-expression evaluator: `OR` passes if any branch passes, `AND` needs every
 * branch, parentheses group, and `X WITH exception` passes only if `X` does.
 */

type Token = "(" | ")" | "AND" | "OR" | "WITH" | { readonly id: string };

function tokenize(expression: string): Token[] {
  const words = expression
    .replace(/([()])/g, " $1 ")
    .trim()
    .split(/\s+/);
  return words
    .filter((word) => word !== "")
    .map((word): Token => {
      const upper = word.toUpperCase();
      if (word === "(" || word === ")") return word;
      if (upper === "AND" || upper === "OR" || upper === "WITH") return upper;
      return { id: word };
    });
}

class Parser {
  private position = 0;

  constructor(
    private readonly tokens: readonly Token[],
    private readonly allowed: (id: string) => boolean,
  ) {}

  parse(): boolean {
    const result = this.or();
    if (this.position !== this.tokens.length) throw new Error("trailing tokens");
    return result;
  }

  private or(): boolean {
    let result = this.and();
    while (this.peek() === "OR") {
      this.position++;
      result = this.and() || result;
    }
    return result;
  }

  private and(): boolean {
    let result = this.atom();
    while (this.peek() === "AND") {
      this.position++;
      result = this.atom() && result;
    }
    return result;
  }

  private atom(): boolean {
    const token = this.tokens[this.position++];
    if (token === "(") {
      const result = this.or();
      if (this.tokens[this.position++] !== ")") throw new Error("missing )");
      return result;
    }
    if (typeof token !== "object") throw new Error("expected a licence id");
    if (this.peek() === "WITH") {
      this.position++;
      if (typeof this.tokens[this.position++] !== "object")
        throw new Error("expected an exception id");
    }
    return this.allowed(token.id);
  }

  private peek(): Token | undefined {
    return this.tokens[this.position];
  }
}

/**
 * True if the expression is satisfied by the allowed licence ids; false if it is not or if it
 * cannot be parsed (an unparseable licence counts as unknown, which fails).
 */
export function satisfies(expression: string, allowed: ReadonlySet<string>): boolean {
  try {
    return new Parser(tokenize(expression), (id) => allowed.has(id)).parse();
  } catch {
    return false;
  }
}

/**
 * Every licence id an expression names, exceptions after `WITH` left out, each once and sorted;
 * empty if it cannot be parsed. The release uses it to ship the full text of each licence.
 */
export function licenceIds(expression: string): string[] {
  const ids = new Set<string>();
  try {
    new Parser(tokenize(expression), (id) => {
      ids.add(id);
      return true;
    }).parse();
  } catch {
    return [];
  }
  return [...ids].sort();
}
