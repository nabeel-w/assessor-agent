import { type AaError, aaError } from "@aa/core";

/** A bundled ISM snapshot that cannot be read as the OSCAL `aa` expects: a packaging fault. */
export const malformed = (message: string, cause?: unknown): AaError =>
  aaError("INTERNAL_PARSE_FAILED", message, cause);

/** A bundled ISM file whose bytes are not the ones its manifest pins (FR-2): never loaded. */
export const tampered = (): AaError =>
  aaError("SECURITY_TAMPER_DETECTED", "A bundled ISM file does not match its pinned SHA-256");
