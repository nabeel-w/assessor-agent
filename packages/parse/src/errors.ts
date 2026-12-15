import { type AaError, aaError } from "@aa/core";

/** The errors the parsers in this package return. Fixed text: never a name or content. */
export const PARSE_ERRORS = Object.freeze({
  limit: aaError("SECURITY_LIMIT_EXCEEDED", "The file breaks a parse limit"),
  unreadable: aaError("INTERNAL_PARSE_FAILED", "The file could not be read"),
});

/** Maps any rejection from a third-party reader to `PARSE_ERRORS.unreadable`. */
export const toUnreadable = (): AaError => PARSE_ERRORS.unreadable;
