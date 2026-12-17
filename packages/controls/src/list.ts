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
import type { IsmSource } from "#src/source.ts";

export interface ListControlsOptions {
  readonly classification: Classification;
  /** The engagement's pinned ISM release; without one, the newest bundled release is used. */
  readonly pinned?: IsmVersion | undefined;
}

/** `aa controls list`: the controls in scope for one classification of one ISM release. */
export function listControls(
  source: IsmSource,
  { classification, pinned }: ListControlsOptions,
): Result<ControlsListJson> {
  const version = andThen(bundledVersions(source.assets), (available) =>
    selectVersion(available, pinned),
  );
  return andThen(version, (ismVersion) =>
    map(loadSnapshot(source, ismVersion), (snapshot) => ({
      ismVersion,
      classification,
      controls: controlsFor(snapshot, classification),
    })),
  );
}
