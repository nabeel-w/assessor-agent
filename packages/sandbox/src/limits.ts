import { MB, MiB, PARSE_LIMITS } from "@aa/core";

/** Limits the parent enforces on one parse (BUILD-SPEC, Data security, Parser isolation). */
export interface SandboxLimits {
  /** Wall-clock time from spawn to exit; the child is killed with SIGKILL when it runs over. */
  readonly timeoutMs: number;
  /** Resident memory of the child; the watchdog kills it when a sample is over this. */
  readonly maxRssBytes: number;
  /**
   * Committed memory the worker's whole tree may have on Windows, through its Job Object (#85).
   * A hard backstop behind the watchdog, held without sampling.
   */
  readonly osMemoryLimitBytes: number;
  /**
   * `RLIMIT_DATA` on each worker process on Linux (#85; none on macOS, where the watchdog is the
   * limit). Unlike the Windows figure it counts address space as well as memory in use, and Bun
   * sizes its own reservations from it: about 60% of the limit at start, up to about 6 GiB. Below
   * that cap the OCR parse ran eight times slower (2 GiB) or crashed (8 GiB) in CI with Bun 1.4,
   * so the figure sits well above it, a backstop behind the watchdog.
   */
  readonly dataLimitBytes: number;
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
  dataLimitBytes: 16_384 * MiB,
  maxInputBytes: MAX_INPUT_BYTES,
  maxOutputBytes: 256 * MiB,
});

/** How often the watchdog samples the child's memory. */
export const DEFAULT_RSS_SAMPLE_MS = 100;
