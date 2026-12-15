import type { AssetTable } from "#src/reader.ts";

/**
 * Every file embedded in the `aa` binary, by asset key (BUILD-SPEC, Build rules: embedded assets
 * are added with `with { type: "file" }` imports and read through this package).
 *
 * No ISM OSCAL snapshot is bundled yet: the release, its source and its licence are open items
 * for a human (issue #21). Adding an ISM release needs no change to `@aa/controls`:
 * 1. put its OSCAL catalogue, its five baseline profiles (NC, OS, P, S, TS) and a `snapshot.json`
 *    manifest (schema `IsmSnapshotManifest` in `@aa/core`) in `src/ism/<version>/`;
 * 2. import each of those files here with `with { type: "file" }` and list it under its key,
 *    for example `"ism/2026.12/snapshot.json"`. Bun gives such an import as a path string, while
 *    TypeScript types a `.json` import as the file's content, so the import needs a cast.
 * The embedded-files test fails until every file under `src/ism/` is listed here.
 */
export const EMBEDDED_FILES: AssetTable = {};
