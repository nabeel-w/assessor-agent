import type { LabelledQuote } from "@aa/core";
import { packFile } from "./pack.ts";

/** A quote of `path`; label tests check that the file's text holds it. */
export const quote = (path: string, text: string): LabelledQuote => ({ path, quote: text });

/** The whole line of `path` that starts with `prefix`, for quoting generated lines. */
export function lineOf(path: string, prefix: string): LabelledQuote {
  const line = packFile(path)
    .text.split("\n")
    .find((l) => l.startsWith(prefix));
  if (line === undefined) throw new Error(`no line starting ${JSON.stringify(prefix)} in ${path}`);
  return quote(path, line);
}
