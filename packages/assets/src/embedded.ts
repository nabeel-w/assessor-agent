// The OCR pack (BUILD-SPEC, Package decisions: OCR; owner decision on #75): tessdata's
// LSTM-only `eng` model (best, converted to integer) as @tesseract.js-data/eng 1.0.0 ships it,
// gzip-compressed. Its SHA-256 and licence are recorded in tools/checks (embedded-data.ts).
import engTrainedData from "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz" with {
  type: "file",
};
import ocrSelfTest from "#src/ocr/self-test.png" with { type: "file" };
import type { AssetTable } from "#src/reader.ts";

/** Asset keys of the OCR pack. */
export const OCR_ASSETS = {
  /** The language data the OCR engine is started with. */
  languageData: "ocr/eng.traineddata.gz",
  /**
   * A synthetic image of `OCR_SELF_TEST_TEXT` in a pixel font, drawn by @aa/parse's test
   * support, that `aa doctor` reads through the parse sandbox to prove OCR works offline.
   */
  selfTestImage: "ocr/self-test.png",
} as const;

/** The text in the OCR self-test image, line by line. */
export const OCR_SELF_TEST_TEXT = ["ACCESS CONTROL POLICY", "SECURITY REVIEW"] as const;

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
export const EMBEDDED_FILES: AssetTable = {
  [OCR_ASSETS.languageData]: engTrainedData,
  [OCR_ASSETS.selfTestImage]: ocrSelfTest,
};
