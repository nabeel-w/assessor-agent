import type { AssetReader } from "@aa/assets";
import {
  andThen,
  Classification,
  type Control,
  err,
  type IsmId,
  IsmSnapshotManifest,
  type IsmVersion,
  ok,
  parseJson,
  type Result,
} from "@aa/core";
import type { z } from "zod";
import { type Baselines, checkBaselines } from "#src/baselines.ts";
import { malformed } from "#src/errors.ts";
import { controlsFromCatalog } from "#src/oscal/catalog.ts";
import { baselineIds } from "#src/oscal/profile.ts";
import { OscalCatalogDocument, OscalProfileDocument } from "#src/oscal/schema.ts";
import { manifestKey, snapshotKey } from "#src/registry.ts";

/** One ISM release: its manifest, every control sorted by id, and each classification's baseline. */
export interface IsmSnapshot {
  readonly manifest: IsmSnapshotManifest;
  readonly controls: readonly Control[];
  readonly baselines: Baselines;
}

function readJson<S extends z.ZodType>(
  assets: AssetReader,
  key: string,
  schema: S,
): Result<z.output<S>> {
  return andThen(assets.read(key), (text) =>
    parseJson(schema, text, (cause) => malformed("Bundled ISM file is not valid OSCAL", cause)),
  );
}

function readManifest(assets: AssetReader, version: IsmVersion): Result<IsmSnapshotManifest> {
  return andThen(readJson(assets, manifestKey(version), IsmSnapshotManifest), (manifest) =>
    manifest.version === version
      ? ok(manifest)
      : err(malformed("ISM snapshot manifest names another release")),
  );
}

function readBaselines(assets: AssetReader, manifest: IsmSnapshotManifest): Result<Baselines> {
  const baselines: Partial<Record<Classification, IsmId[]>> = {};
  for (const classification of Classification.options) {
    const key = snapshotKey(manifest.version, manifest.baselines[classification]);
    const ids = andThen(readJson(assets, key, OscalProfileDocument), (doc) =>
      baselineIds(doc.profile),
    );
    if (!ids.ok) return ids;
    baselines[classification] = ids.value;
  }
  return ok(baselines as Baselines);
}

/** Loads and cross-checks one bundled ISM release. Reads only through `assets`; no network, no disk writes. */
export function loadSnapshot(assets: AssetReader, version: IsmVersion): Result<IsmSnapshot> {
  return andThen(readManifest(assets, version), (manifest) => {
    const key = snapshotKey(version, manifest.catalog);
    const controls = andThen(readJson(assets, key, OscalCatalogDocument), (doc) =>
      controlsFromCatalog(doc.catalog.groups),
    );
    if (!controls.ok) return controls;
    const baselines = readBaselines(assets, manifest);
    if (!baselines.ok) return baselines;
    const checked = checkBaselines(controls.value, baselines.value);
    if (!checked.ok) return checked;
    return ok({ manifest, controls: controls.value, baselines: baselines.value });
  });
}

/** The controls in a classification's baseline, sorted by id. */
export function controlsFor(snapshot: IsmSnapshot, classification: Classification): Control[] {
  const inBaseline = new Set(snapshot.baselines[classification]);
  return snapshot.controls.filter((control) => inBaseline.has(control.ismId));
}
