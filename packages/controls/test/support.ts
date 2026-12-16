import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type AssetReader, type AssetTable, createAssetReader } from "@aa/assets";
import { aaError, err, ok } from "@aa/core";

/**
 * Synthetic ISM snapshots in the same OSCAL shape as ASD's release; no ASD data. Exported to other
 * workspaces' tests as `@aa/controls/testing`; product code never imports it.
 */
export const FIXTURE_ROOT = join(import.meta.dir, "fixtures");

/** Asset key to file path for the given fixture snapshot folders, as `EMBEDDED_FILES` would list them. */
export function fixtureTable(...versions: string[]): AssetTable {
  const table: Record<string, string> = {};
  for (const version of versions) {
    for (const file of readdirSync(join(FIXTURE_ROOT, "ism", version))) {
      table[`ism/${version}/${file}`] = join(FIXTURE_ROOT, "ism", version, file);
    }
  }
  return table;
}

/** A reader over the fixture files, through the same reader the bundled assets use. */
export const fixtureAssets = (...versions: string[]): AssetReader =>
  createAssetReader(fixtureTable(...versions));

/** Asset key to text, for tests that change a fixture before loading it. */
export function fixtureTexts(...versions: string[]): Record<string, string> {
  return Object.fromEntries(
    Object.entries(fixtureTable(...versions)).map(([key, path]) => [
      key,
      readFileSync(path, "utf8"),
    ]),
  );
}

/** An in-memory reader over asset texts. */
export function memoryAssets(files: Readonly<Record<string, string>>): AssetReader {
  const keys = Object.keys(files).sort();
  return {
    list: (prefix) => keys.filter((key) => key.startsWith(prefix)),
    read: (key) => {
      const text = files[key];
      return text === undefined ? err(aaError("INTERNAL_IO", "missing")) : ok(text);
    },
    readBytes: (key) => {
      const text = files[key];
      return text === undefined
        ? err(aaError("INTERNAL_IO", "missing"))
        : ok(new TextEncoder().encode(text));
    },
  };
}

/** The ids a profile file selects, read straight from its JSON without the loader. */
export function profileIdCount(texts: Readonly<Record<string, string>>, key: string): number {
  const profile = JSON.parse(texts[key] ?? "null").profile;
  const ids = profile.imports.flatMap(
    (imported: { "include-controls": { "with-ids": string[] }[] }) =>
      imported["include-controls"].flatMap((include) => include["with-ids"]),
  );
  return new Set(ids).size;
}
