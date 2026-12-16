import { type AaError, aaError } from "@aa/core";

/** The errors the parsers in this package return. Fixed text: never a name or content. */
export const PARSE_ERRORS = Object.freeze({
  limit: aaError("SECURITY_LIMIT_EXCEEDED", "The file breaks a parse limit"),
  unreadable: aaError("INTERNAL_PARSE_FAILED", "The file could not be read"),
  /**
   * An image over the image size limits or the OCR time limit. These bound the work on one
   * image, not the expansion of the whole file: the image alone is lost, so inside a zip or an
   * email it is a `failed` entry and the files beside it are still read. As the top file it is
   * a broken limit like any other.
   */
  imageLimit: aaError("SECURITY_LIMIT_EXCEEDED", "The image breaks a size or OCR time limit"),
});

/** True for a limit that ends the parse of one file only (`PARSE_ERRORS.imageLimit`). */
export const endsOneFileOnly = (error: AaError): boolean =>
  error.code === PARSE_ERRORS.imageLimit.code && error.message === PARSE_ERRORS.imageLimit.message;

/** Maps any rejection from a third-party reader to `PARSE_ERRORS.unreadable`. */
export const toUnreadable = (): AaError => PARSE_ERRORS.unreadable;
