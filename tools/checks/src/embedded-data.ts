/**
 * Third-party data files compiled into the binary (packages/assets), each pinned by package
 * version and by SHA-256, so a changed file in a re-published or tampered package fails
 * check:embedded-data before it can reach a release. The licence is the data's own, read from
 * its upstream source, which can differ from the npm package's licence field.
 */
export interface EmbeddedData {
  /** The npm package that ships the file, on the approved list at `version`. */
  readonly package: string;
  readonly version: string;
  /** The file's path inside the package, as `importedBy` imports it (`<package>/<file>`). */
  readonly file: string;
  /** The source file, relative to the repo root, whose `with { type: "file" }` import embeds it. */
  readonly importedBy: string;
  /** SHA-256 of the file as shipped (lower-case hex). */
  readonly sha256: string;
  /** SHA-256 of the gunzipped content, for a `.gz` file: what tesseract reads. */
  readonly contentSha256?: string;
  /** SPDX licence of the data itself. */
  readonly licence: string;
  readonly source: string;
}

export const EMBEDDED_DATA: readonly EmbeddedData[] = [
  {
    package: "@tesseract.js-data/eng",
    version: "1.0.0",
    file: "4.0.0_best_int/eng.traineddata.gz",
    importedBy: "packages/assets/src/embedded.ts",
    sha256: "45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91",
    contentSha256: "5dc5d8d640a212c9d6184921ba103b186f50e0fed9ee716c53e6b312b400d747",
    licence: "Apache-2.0",
    source:
      "tesseract-ocr tessdata_best eng (4.0.0, integerised); the npm package's licence field (MIT) covers its packaging. Approved by the owner in #75.",
  },
];
