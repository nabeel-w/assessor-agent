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
  type SnapshotFile,
} from "@aa/core";
import type { z } from "zod";
import { type Baselines, checkBaselines } from "#src/baselines.ts";
import { malformed, tampered } from "#src/errors.ts";
import { controlsFromCatalog } from "#src/oscal/catalog.ts";
import { baselineIds } from "#src/oscal/profile.ts";
import { OscalCatalogDocument, OscalProfileDocument } from "#src/oscal/schema.ts";
import { manifestKey, snapshotKey } from "#src/registry.ts";
import type { IsmSource } from "#src/source.ts";

/** One ISM release: its manifest, every control sorted by id, and each classification's baseline. */
export interface IsmSnapshot {
  readonly manifest: IsmSnapshotManifest;
  readonly controls: readonly Control[];
  readonly baselines: Baselines;
}

const notOscal = (cause: unknown) => malformed("Bundled ISM file is not valid OSCAL", cause);

function readManifest(assets: AssetReader, version: IsmVersion): Result<IsmSnapshotManifest> {
  const manifest = andThen(assets.read(manifestKey(version)), (text) =>
    parseJson(IsmSnapshotManifest, text, notOscal),
  );
  return andThen(manifest, (value) =>
    value.version === version
      ? ok(value)
      : err(malformed("ISM snapshot manifest names another release")),
  );
}

/**
 * One OSCAL file of the release, parsed only once its bytes hash to the SHA-256 the manifest pins
 * (FR-2): a file that differs is SECURITY_TAMPER_DETECTED and is never parsed.
 */
function readPinned<S extends z.ZodType>(
  source: IsmSource,
  version: IsmVersion,
  pinned: SnapshotFile,
  schema: S,
): Result<z.output<S>> {
  const bytes = source.assets.readBytes(snapshotKey(version, pinned.file));
  if (!bytes.ok) return bytes;
  if (source.digest.sha256(bytes.value) !== pinned.sha256) return err(tampered());
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.value);
  } catch (cause) {
    return err(notOscal(cause));
  }
  return parseJson(schema, text, notOscal);
}

function readBaselines(source: IsmSource, manifest: IsmSnapshotManifest): Result<Baselines> {
  const baselines: Partial<Record<Classification, IsmId[]>> = {};
  for (const classification of Classification.options) {
    const profile = manifest.baselines[classification];
    const ids = andThen(
      readPinned(source, manifest.version, profile, OscalProfileDocument),
      (doc) => baselineIds(doc.profile),
    );
    if (!ids.ok) return ids;
    baselines[classification] = ids.value;
  }
  return ok(baselines as Baselines);
}

function readControls(source: IsmSource, manifest: IsmSnapshotManifest): Result<Control[]> {
  const doc = readPinned(source, manifest.version, manifest.catalog, OscalCatalogDocument);
  return andThen(doc, ({ catalog }) =>
    catalog.metadata.version === manifest.version
      ? controlsFromCatalog(catalog.groups)
      : err(malformed("ISM catalogue is another release than its manifest names")),
  );
}

/**
 * Loads and cross-checks one bundled ISM release: every file against its pinned SHA-256 first,
 * then its OSCAL. Reads only through `source`; no network, no disk writes.
 */
export function loadSnapshot(source: IsmSource, version: IsmVersion): Result<IsmSnapshot> {
  return andThen(readManifest(source.assets, version), (manifest) => {
    const controls = readControls(source, manifest);
    if (!controls.ok) return controls;
    const baselines = readBaselines(source, manifest);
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
