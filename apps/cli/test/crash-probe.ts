/**
 * Stand-in for `aa` crashing outside commander: installs the real crash handlers, then throws (or
 * rejects) an error that carries `PROBE_CANARY` in its message, cause and path. Run by
 * crash-support.test.ts with arguments like a real command line (`init --data-dir <dir>`).
 */
import { readFileSync } from "node:fs";
import { installCrashHandlers, processCrashDeps } from "#src/support/crash-handler.ts";

installCrashHandlers(processCrashDeps(true));
const canary = process.env.PROBE_CANARY ?? "";

if (process.env.PROBE_MODE === "reject") {
  void Promise.reject(new Error(canary, { cause: canary }));
} else {
  setTimeout(() => readFileSync(`/nonexistent/${canary}/Firewall Rules.xlsx`), 0);
}
