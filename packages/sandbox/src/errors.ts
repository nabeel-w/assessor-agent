import { type AaError, aaError } from "@aa/core";
import type { WorkerFailure } from "#src/protocol.ts";

/** Every way a sandboxed parse can fail, as seen by the parent. */
export type SandboxFailure =
  | WorkerFailure
  | "input_too_large"
  | "timeout"
  | "memory_limit"
  | "watchdog_unavailable"
  | "output_limit"
  | "crashed"
  | "malformed_output"
  | "spawn_failed"
  | "unexpected";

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
  unexpected: aaError("INTERNAL_UNEXPECTED", "Parse sandbox failed unexpectedly"),
});
