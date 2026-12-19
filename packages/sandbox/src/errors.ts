import { type AaError, aaError, type ParseFailure } from "@aa/core";

/** Every way a sandboxed parse can fail, as seen by the parent (`ParseFailure` in core). */
export type SandboxFailure = ParseFailure;

/**
 * One fixed error per failure. The parent never passes on anything the child says about a
 * failure beyond its closed code, so no evidence text or file name can reach a message.
 */
export const SANDBOX_ERRORS: Readonly<Record<SandboxFailure, AaError>> = Object.freeze({
  input_too_large: aaError("SECURITY_LIMIT_EXCEEDED", "File is larger than the parse size limit"),
  timeout: aaError(
    "SECURITY_LIMIT_EXCEEDED",
    "Parse worker ran past its time limit and was killed",
  ),
  memory_limit: aaError(
    "SECURITY_LIMIT_EXCEEDED",
    "Parse worker went over its memory limit and was killed",
  ),
  watchdog_unavailable: aaError(
    "SECURITY_LIMIT_EXCEEDED",
    "Parse sandbox cannot read the worker's memory use, so the parse was refused",
  ),
  containment_unavailable: aaError(
    "SECURITY_LIMIT_EXCEEDED",
    "Parse sandbox cannot put an OS limit on the worker's process tree, so the parse was refused",
  ),
  output_limit: aaError(
    "SECURITY_LIMIT_EXCEEDED",
    "Parse worker went over its output limit and was killed",
  ),
  limit_exceeded: aaError("SECURITY_LIMIT_EXCEEDED", "File broke a parser limit"),
  crashed: aaError("INTERNAL_PARSE_FAILED", "Parse worker exited abnormally"),
  malformed_output: aaError("INTERNAL_PARSE_FAILED", "Parse worker sent a malformed reply"),
  bad_request: aaError("INTERNAL_PARSE_FAILED", "Parse worker refused the request"),
  unsupported_media_type: aaError("INTERNAL_PARSE_FAILED", "No parser for this media type"),
  parse_failed: aaError("INTERNAL_PARSE_FAILED", "File could not be parsed"),
  spawn_failed: aaError("INTERNAL_UNEXPECTED", "Parse worker could not be started"),
  cancelled: aaError("USER_CANCELLED", "Parse was cancelled"),
  unexpected: aaError("INTERNAL_UNEXPECTED", "Parse sandbox failed unexpectedly"),
});

/** The failure code of an error from `parseInSandbox`, or undefined for any other error. */
export function sandboxFailureOf(error: AaError): SandboxFailure | undefined {
  const found = Object.entries(SANDBOX_ERRORS).find(([, known]) => known === error);
  return found?.[0] as SandboxFailure | undefined;
}
