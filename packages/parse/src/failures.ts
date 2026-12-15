import { type AaError, aaError } from "@aa/core";

/**
 * The fixed errors a parser returns. Messages are our own text, never anything from the file;
 * the sandbox maps the code to a closed failure either way.
 */
const PARSE_FAILED: AaError = aaError("INTERNAL_PARSE_FAILED", "File could not be parsed");
export const NOT_TEXT: AaError = aaError("INTERNAL_PARSE_FAILED", "Text is not valid Unicode");
export const PAGE_LIMIT: AaError = aaError(
  "SECURITY_LIMIT_EXCEEDED",
  "Document has more pages than the parse limit",
);

/** Maps any rejection from a third-party reader to `PARSE_FAILED`. */
export const toParseFailed = (): AaError => PARSE_FAILED;
