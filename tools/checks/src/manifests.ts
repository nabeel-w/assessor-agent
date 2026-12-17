import { DEPENDENCY_FIELDS } from "#src/approved.ts";
import { isRecord, readJson } from "#src/json.ts";
import type { Repo } from "#src/repo.ts";
import { WORKSPACE_ROOTS } from "#src/sources.ts";

export type DependencyField = (typeof DEPENDENCY_FIELDS)[number];

/** A parsed package.json. `data` is null when the file is not a JSON object. */
export interface Manifest {
  readonly path: string;
  readonly data: Readonly<Record<string, unknown>> | null;
}

/** One dependency listed in a package.json. */
export interface DependencyEntry {
  readonly field: DependencyField;
  readonly name: string;
  readonly version: string;
}

export function readManifest(repo: Repo, path: string): Manifest {
  const json = readJson(repo, path);
  return { path, data: isRecord(json) ? json : null };
}

/** The root package.json and the package.json of every workspace that has one. */
export function listManifests(repo: Repo): Manifest[] {
  const workspaceManifests = WORKSPACE_ROOTS.flatMap((root) =>
    [...repo.listDir(root)]
      .sort()
      .filter((name) => repo.isDir(`${root}/${name}`))
      .map((name) => `${root}/${name}/package.json`)
      .filter((path) => repo.readText(path) !== undefined),
  );
  return ["package.json", ...workspaceManifests].map((path) => readManifest(repo, path));
}

/** A string-to-string field of a manifest, such as `dependencies`; empty if absent. */
export function stringMap(manifest: Manifest, field: string): Record<string, string> {
  const value = manifest.data?.[field];
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => [key, typeof v === "string" ? v : String(v)]),
  );
}

/** Every dependency the manifest lists, across all dependency fields. */
export function dependencyEntries(manifest: Manifest): DependencyEntry[] {
  return DEPENDENCY_FIELDS.flatMap((field) =>
    Object.entries(stringMap(manifest, field)).map(([name, version]) => ({ field, name, version })),
  );
}
