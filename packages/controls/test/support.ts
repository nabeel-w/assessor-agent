import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type AssetReader, type AssetTable, createAssetReader } from "@aa/assets";
import {
  aaError,
  Classification,
  type Control,
  type DigestPort,
  err,
  type IsmId,
  IsmSnapshotManifest,
  type IsmVersion,
  ok,
  type SnapshotFile,
} from "@aa/core";
import type { IsmSnapshot } from "#src/snapshot.ts";
import type { IsmSource } from "#src/source.ts";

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

/**
 * A stand-in for SHA-256 in this package's tests, which may not use crypto APIs: 256 bits of
 * four seeded wyhash runs, so different bytes give a different digest. Not a secure hash; the
 * fixtures' manifests pin real SHA-256s, which `apps/cli` tests check with `@aa/crypto`.
 */
export const testDigest: DigestPort = {
  sha256: (bytes) =>
    [1n, 2n, 3n, 4n]
      .map((seed) => BigInt(Bun.hash.wyhash(bytes, seed)).toString(16).padStart(16, "0"))
      .join(""),
};

const encode = (text: string) => new TextEncoder().encode(text);

function parseOrNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * `files` with every manifest's pins set to `testDigest` of the files as they are now, so a test that
 * changes a file reaches the loader's later checks instead of its hash check.
 */
export function repinned(files: Readonly<Record<string, string>>): Record<string, string> {
  const out = { ...files };
  for (const key of Object.keys(files).filter((name) => name.endsWith("/snapshot.json"))) {
    const folder = key.slice(0, -"snapshot.json".length);
    const parsed = IsmSnapshotManifest.safeParse(parseOrNull(files[key] ?? ""));
    if (!parsed.success) continue;
    const manifest = parsed.data;
    const pin = (pinned: SnapshotFile): SnapshotFile => {
      const text = files[`${folder}${pinned.file}`];
      return text === undefined ? pinned : { ...pinned, sha256: testDigest.sha256(encode(text)) };
    };
    const baselines = Object.fromEntries(
      Object.entries(manifest.baselines).map(([c, pinned]) => [c, pin(pinned)]),
    );
    out[key] = JSON.stringify({ ...manifest, catalog: pin(manifest.catalog), baselines });
  }
  return out;
}

/** An `IsmSource` over asset texts, repinned to `testDigest`. */
export const sourceOf = (files: Readonly<Record<string, string>>): IsmSource => ({
  assets: memoryAssets(repinned(files)),
  digest: testDigest,
});

/** An `IsmSource` over the fixture releases, repinned to `testDigest`. */
export const fixtureSource = (...versions: string[]): IsmSource =>
  sourceOf(fixtureTexts(...versions));

/** The control ids a profile file selects (principles left out), read straight from its JSON. */
export function profileIdCount(texts: Readonly<Record<string, string>>, key: string): number {
  const profile = JSON.parse(texts[key] ?? "null").profile;
  const ids = profile.imports.flatMap(
    (imported: { "include-controls": { "with-ids": string[] }[] }) =>
      imported["include-controls"].flatMap((include) => include["with-ids"]),
  );
  return new Set(ids.filter((id: string) => !id.startsWith("ism-principle-"))).size;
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
  const files: Partial<Record<Classification, SnapshotFile>> = {};
  const unpinned = (file: string): SnapshotFile => ({ file, sha256: "0".repeat(64) });
  for (const classification of Classification.options) {
    baselines[classification] = full
      .filter((control) => control.applicability.includes(classification))
      .map((control) => control.ismId);
    files[classification] = unpinned(`${classification}.json`);
  }
  return {
    manifest: {
      version,
      title: `Synthetic ISM ${version}`,
      source: "https://synthetic.invalid/ism",
      licence: "none",
      attribution: "synthetic test data",
      catalog: unpinned("catalog.json"),
      baselines: files as IsmSnapshot["manifest"]["baselines"],
    },
    controls: full,
    baselines: baselines as IsmSnapshot["baselines"],
  };
}
