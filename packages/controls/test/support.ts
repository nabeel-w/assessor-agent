import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type AssetReader, type AssetTable, createAssetReader } from "@aa/assets";
import {
  aaError,
  Classification,
  type Control,
  err,
  type IsmId,
  type IsmVersion,
  ok,
} from "@aa/core";
import type { IsmSnapshot } from "#src/snapshot.ts";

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

/**
 * An in-memory ISM release of synthetic controls, consistent as `loadSnapshot` checks it: each
 * baseline is the controls whose applicability names it. A control applies to every
 * classification, at revision 1, unless `control` says otherwise.
 */
export function syntheticSnapshot(
  version: IsmVersion,
  controls: readonly (Partial<Control> & { readonly ismId: IsmId })[],
): IsmSnapshot {
  const full: Control[] = controls
    .map((control) => ({
      revision: 1,
      updated: "Jan-00",
      statement: `Synthetic statement for ${control.ismId}.`,
      guidance: "",
      applicability: [...Classification.options],
      essentialEight: [],
      family: "Synthetic guideline",
      topic: `Synthetic topic ${control.ismId}`,
      ...control,
    }))
    .sort((a, b) => (a.ismId < b.ismId ? -1 : 1));
  const baselines: Partial<Record<Classification, IsmId[]>> = {};
  const files: Partial<Record<Classification, string>> = {};
  for (const classification of Classification.options) {
    baselines[classification] = full
      .filter((control) => control.applicability.includes(classification))
      .map((control) => control.ismId);
    files[classification] = `${classification}.json`;
  }
  return {
    manifest: {
      version,
      title: `Synthetic ISM ${version}`,
      source: "synthetic test data",
      licence: "none",
      catalog: "catalog.json",
      baselines: files as IsmSnapshot["manifest"]["baselines"],
    },
    controls: full,
    baselines: baselines as IsmSnapshot["baselines"],
  };
}
