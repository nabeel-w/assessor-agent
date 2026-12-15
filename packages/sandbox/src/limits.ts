import { PARSE_LIMITS } from "@aa/core";

const MiB = 1024 * 1024;

/**
 * The spec writes these limits in decimal megabytes ("200 MB per file", "RSS passes 512 MB") and
 * spells out binary units where it means them ("64 MiB", "64 KiB"), so MB here is 10^6 bytes.
 */
const MB = 1_000_000;

/** Limits the parent enforces on one parse (BUILD-SPEC, Data security, Parser isolation). */
export interface SandboxLimits {
  /** Wall-clock time from spawn to exit; the child is killed with SIGKILL when it runs over. */
  readonly timeoutMs: number;
  /** Resident memory of the child; the watchdog kills it when a sample is over this. */
  readonly maxRssBytes: number;
  /** Size of the file handed to the child; a larger file is refused before anything is spawned. */
  readonly maxInputBytes: number;
  /** Bytes the child may write to stdout; the child is killed as soon as it writes more. */
  readonly maxOutputBytes: number;
}

/** Hard limit on one file's size (Parser isolation: 200 MB per file). */
export const MAX_INPUT_BYTES = PARSE_LIMITS.maxFileBytes;

export const DEFAULT_SANDBOX_LIMITS: SandboxLimits = Object.freeze({
  timeoutMs: 60_000,
  maxRssBytes: 512 * MB,
  maxInputBytes: MAX_INPUT_BYTES,
  maxOutputBytes: 256 * MiB,
});

/** How often the watchdog samples the child's memory. */
export const DEFAULT_RSS_SAMPLE_MS = 100;
