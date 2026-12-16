import { aaError, EngagementId, EngagementManifest, err, ok, type Result } from "@aa/core";
import { type EngagementPaths, engagementPaths, readManifest } from "@aa/store";
import { encodeToml } from "#src/engagement/toml.ts";

const NOT_FOUND = aaError(
  "USER_NOT_FOUND",
  "There is no engagement with this id in the data folder",
);
const MALFORMED = aaError("SECURITY_REFUSED", "engagement.toml is malformed");
const OTHER_ENGAGEMENT = aaError(
  "SECURITY_TAMPER_DETECTED",
  "engagement.toml belongs to another engagement",
);

/** `engagement.toml`'s text for a manifest. */
export const manifestText = (manifest: EngagementManifest): string => encodeToml(manifest);

/** Parses the manifest's text: TOML, then the core schema. A file that fails either is refused. */
export function parseManifest(text: string): Result<EngagementManifest> {
  let value: unknown;
  try {
    value = Bun.TOML.parse(text);
  } catch {
    return err(MALFORMED);
  }
  const parsed = EngagementManifest.safeParse(value);
  return parsed.success ? ok(parsed.data) : err(MALFORMED);
}

export interface LoadedManifest {
  readonly paths: EngagementPaths;
  readonly manifest: EngagementManifest;
}

/**
 * The engagement's folder and manifest, with no key. An engagement exists once `aa init` wrote
 * its manifest, so a folder without one (an init that crashed) is USER_NOT_FOUND, as is an
 * unknown id; a manifest that names another engagement is tampering.
 */
export async function loadManifest(
  dataRoot: string,
  engagementId: string,
): Promise<Result<LoadedManifest>> {
  const paths = engagementPaths(dataRoot, engagementId);
  if (!paths.ok) return paths;
  const text = await readManifest(paths.value);
  if (!text.ok) return text;
  if (text.value === null) return err(NOT_FOUND);
  const manifest = parseManifest(text.value);
  if (!manifest.ok) return manifest;
  if (manifest.value.id !== EngagementId.parse(engagementId)) return err(OTHER_ENGAGEMENT);
  return ok({ paths: paths.value, manifest: manifest.value });
}
