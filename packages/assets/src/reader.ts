import { readFileSync } from "node:fs";
import { aaError, err, ok, type Result } from "@aa/core";

/**
 * Read-only access to the files bundled with `aa`. Keys are `/`-separated paths relative to the
 * asset root, for example `ism/2026.12/snapshot.json`, on every platform.
 */
export interface AssetReader {
  /** Every key that starts with `prefix`, sorted. */
  list(prefix: string): readonly string[];
  /** The UTF-8 text of one asset. */
  read(key: string): Result<string>;
  /** The bytes of one asset, such as the OCR language data. */
  readBytes(key: string): Result<Uint8Array>;
}

/** Asset key to the path Bun gives a `with { type: "file" }` import (in `/$bunfs/` when compiled). */
export type AssetTable = Readonly<Record<string, string>>;

/** An AssetReader over a table of embedded files. Only keys in the table can ever be read. */
export function createAssetReader(table: AssetTable): AssetReader {
  const keys = Object.keys(table).sort();
  const readKey = <T>(key: string, decode: (path: string) => T): Result<T> => {
    const path = Object.hasOwn(table, key) ? table[key] : undefined;
    if (path === undefined) return err(aaError("INTERNAL_IO", "Bundled asset is missing"));
    try {
      return ok(decode(path));
    } catch (cause) {
      return err(aaError("INTERNAL_IO", "Bundled asset could not be read", cause));
    }
  };
  return {
    list: (prefix) => keys.filter((key) => key.startsWith(prefix)),
    read: (key) => readKey(key, (path) => readFileSync(path, "utf8")),
    readBytes: (key) => readKey(key, (path) => new Uint8Array(readFileSync(path))),
  };
}
