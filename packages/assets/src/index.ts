/** @aa/assets: embedded ISM OSCAL snapshot, templates, OCR data, read through one function. */
import { EMBEDDED_FILES } from "#src/embedded.ts";

export { OCR_ASSETS, OCR_SELF_TEST_TEXT } from "#src/embedded.ts";

import { type AssetReader, createAssetReader } from "#src/reader.ts";

export { type AssetReader, type AssetTable, createAssetReader } from "#src/reader.ts";

/** The files bundled with this build of `aa`. */
export const bundledAssets: AssetReader = createAssetReader(EMBEDDED_FILES);
