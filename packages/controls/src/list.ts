import type { AssetReader } from "@aa/assets";
import {
  andThen,
  type Classification,
  type ControlsListJson,
  type IsmVersion,
  map,
  type Result,
} from "@aa/core";
import { bundledVersions, selectVersion } from "#src/registry.ts";
import { controlsFor, loadSnapshot } from "#src/snapshot.ts";

export interface ListControlsOptions {
  readonly classification: Classification;
  /** The engagement's pinned ISM release; without one, the newest bundled release is used. */
  readonly pinned?: IsmVersion | undefined;
}

/** `aa controls list`: the controls in scope for one classification of one ISM release. */
export function listControls(
  assets: AssetReader,
  { classification, pinned }: ListControlsOptions,
): Result<ControlsListJson> {
  const version = andThen(bundledVersions(assets), (available) => selectVersion(available, pinned));
  return andThen(version, (ismVersion) =>
    map(loadSnapshot(assets, ismVersion), (snapshot) => ({
      ismVersion,
      classification,
      controls: controlsFor(snapshot, classification),
    })),
  );
}
