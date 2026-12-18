import { KiB } from "@aa/core";

/**
 * The OS memory limit on Linux and macOS (#85): the worker starts under `RLIMIT_DATA`, set by
 * `/bin/sh` (`ulimit -d`) just before it execs the worker, so the limit is in place before the
 * worker runs any code and every process the worker starts inherits it, a grandchild that left
 * the process group included. No native code is needed for this.
 *
 * Linux enforces it on every private writable mapping, so it holds without the watchdog's
 * sampling. macOS accepts the limit but does not apply it to `mmap`, where Bun allocates, so on
 * macOS the watchdog stays the memory limit (threat model, Parser isolation).
 */

/** The shell's exit code when it could not set the limit; the worker never started. */
export const LIMIT_REFUSED_EXIT = 125;

/**
 * Sets the limit, then replaces itself with the worker through `env -i`, which starts the worker
 * with exactly the assignments it is given: a shell would add variables of its own (PWD, SHLVL).
 * The pid stays the same through both execs, so the worker leads the group it was spawned in.
 */
const SCRIPT = `ulimit -d "$1" || exit ${LIMIT_REFUSED_EXIT}; shift; exec /usr/bin/env -i "$@"`;

/**
 * argv that starts `command` under a data limit of `maxBytes`, with only `env` in its
 * environment. Every tool is named by its absolute path, never looked up on PATH.
 */
export function dataLimitedCommand(
  command: readonly [string, ...string[]],
  maxBytes: number,
  env: Readonly<Record<string, string>>,
): [string, ...string[]] {
  const kib = Math.max(1, Math.floor(maxBytes / KiB));
  const assignments = Object.entries(env).map(([name, value]) => `${name}=${value}`);
  return ["/bin/sh", "-c", SCRIPT, "aa-parse", String(kib), ...assignments, ...command];
}
