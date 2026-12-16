import type { Repo } from "#src/repo.ts";

/** True for a plain JSON object (not null, not an array). */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Parses a JSON file in the repo; undefined if it is missing or not valid JSON. */
export function readJson(repo: Repo, path: string): unknown {
  const text = repo.readText(path);
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A JSON string literal or one of the six structural characters; numbers and literals are skipped. */
const JSON_TOKEN = /"(?:[^"\\]|\\.)*"|[{}[\],:]/g;

/** An open object (with the keys read so far) or array, and the keys that lead to it. */
interface Container {
  readonly keys: Set<string> | undefined;
  readonly path: readonly string[];
}

/**
 * Every key that appears more than once in one object of a JSON text, with the keys of the
 * objects that hold it (`["exports", "./a"]`). `JSON.parse` keeps the last of two equal keys and
 * Bun's package.json reader the first, so a duplicate can hide what Bun loads. Keys are compared
 * after their escapes are decoded. Empty if there are none, or if the text is not valid JSON.
 */
export function duplicateKeys(text: string): string[][] {
  try {
    JSON.parse(text);
  } catch {
    return [];
  }
  const found: string[][] = [];
  const stack: Container[] = [];
  let expectKey = false;
  let lastKey = "";
  for (const [token] of text.matchAll(JSON_TOKEN)) {
    const top = stack.at(-1);
    if (token === "{" || token === "[") {
      const path = top === undefined ? [] : [...top.path, top.keys ? lastKey : "[]"];
      stack.push({ keys: token === "{" ? new Set() : undefined, path });
      expectKey = token === "{";
    } else if (token === "}" || token === "]") {
      stack.pop();
      expectKey = false;
    } else if (token === ",") {
      expectKey = top?.keys !== undefined;
    } else if (token === ":") {
      expectKey = false;
    } else if (expectKey && top?.keys !== undefined) {
      lastKey = JSON.parse(token) as string;
      if (top.keys.has(lastKey)) found.push([...top.path, lastKey]);
      top.keys.add(lastKey);
      expectKey = false;
    }
  }
  return found;
}
