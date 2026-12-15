import { type AaError, aaError } from "@aa/core";

/** A bundled ISM snapshot that cannot be read as the OSCAL `aa` expects: a packaging fault. */
export const malformed = (message: string, cause?: unknown): AaError =>
  aaError("INTERNAL_PARSE_FAILED", message, cause);
