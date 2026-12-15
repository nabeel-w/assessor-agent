/**
 * Process-group containment for the parse worker on Linux and macOS. The worker is spawned
 * detached, so it leads a new session and process group, and every kill goes to the whole group
 * with SIGKILL: a grandchild the worker started dies with it and cannot keep a pipe open or hold
 * memory after the parse is over.
 *
 * Known limits until the approved OS-level step (rlimit, and a Job Object on Windows):
 * - A grandchild that calls setsid itself leaves the group and escapes the kill.
 * - On Windows there is no process group: only the worker itself is killed, and a grandchild can
 *   outlive it. The parent still returns at the limit, because the stdout read is cancelled.
 *   Tracked in issue #85.
 */

/** True where the worker runs in its own process group. */
export const usesProcessGroup = (platform: NodeJS.Platform = process.platform): boolean =>
  platform !== "win32";

/** Groups of workers that are running, killed if the parent exits or is signalled first. */
const liveGroups = new Set<number>();
const FORWARDED_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

function killGroup(pgid: number): void {
  try {
    process.kill(-pgid, "SIGKILL");
  } catch {
    // The group is already empty.
  }
}

const killAllGroups = () => {
  for (const pgid of liveGroups) killGroup(pgid);
};

/**
 * A detached worker is out of the terminal's foreground group, so Ctrl-C no longer reaches it.
 * While any worker runs, a signal to the parent kills every worker group first; if nothing else
 * handles the signal, it is then raised again so the parent ends as it would have.
 */
function onSignal(signal: NodeJS.Signals): void {
  killAllGroups();
  liveGroups.clear();
  uninstall();
  if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
}

function install(): void {
  process.on("exit", killAllGroups);
  for (const signal of FORWARDED_SIGNALS) process.on(signal, onSignal);
}

function uninstall(): void {
  process.off("exit", killAllGroups);
  for (const signal of FORWARDED_SIGNALS) process.off(signal, onSignal);
}

/**
 * Tracks one worker's process group and returns the function that kills it: the whole group
 * with SIGKILL, once, after which it is no longer tracked. Call it on every exit path.
 */
export function trackProcessGroup(pgid: number): () => void {
  if (liveGroups.size === 0) install();
  liveGroups.add(pgid);
  return () => {
    killGroup(pgid);
    if (liveGroups.delete(pgid) && liveGroups.size === 0) uninstall();
  };
}
