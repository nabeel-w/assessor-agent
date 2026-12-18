import { MB, MiB, PARSE_LIMITS } from "@aa/core";

/** Limits the parent enforces on one parse (BUILD-SPEC, Data security, Parser isolation). */
export interface SandboxLimits {
  /** Wall-clock time from spawn to exit; the child is killed with SIGKILL when it runs over. */
  readonly timeoutMs: number;
  /** Resident memory of the child; the watchdog kills it when a sample is over this. */
  readonly maxRssBytes: number;
  /**
   * Memory the OS lets the worker's tree have, without sampling (#85): `RLIMIT_DATA` on each
   * process on Linux (none on macOS, where the watchdog is the limit), and the whole tree's
   * committed memory through its Job Object on Windows. A hard backstop behind the watchdog, set
   * well above `maxRssBytes` because Bun reserves part of it at start.
   */
  readonly osMemoryLimitBytes: number;
  /** Size of the file handed to the child; a larger file is refused before anything is spawned. */
  readonly maxInputBytes: number;
  /** Bytes the child may write to stdout; the child is killed as soon as it writes more. */
  readonly maxOutputBytes: number;
}

/*
 * Memory budget of one parse (#86): the parent holds the file once (the request is streamed to
 * the child without a combined copy) and the child's reply once, up to `maxOutputBytes`; the
 * child holds the request once (`readCapped` grows one buffer in place), plus what its parser
 * needs. The nightly 500-file ingest test measures the whole process tree against the P2-T6
 * budget.
 */

/** Hard limit on one file's size (Parser isolation: 200 MB per file). */
export const MAX_INPUT_BYTES = PARSE_LIMITS.maxFileBytes;

export const DEFAULT_SANDBOX_LIMITS: SandboxLimits = Object.freeze({
  timeoutMs: 60_000,
  maxRssBytes: 512 * MB,
  osMemoryLimitBytes: 2048 * MiB,
  maxInputBytes: MAX_INPUT_BYTES,
  maxOutputBytes: 256 * MiB,
});

/** How often the watchdog samples the child's memory. */
export const DEFAULT_RSS_SAMPLE_MS = 100;
