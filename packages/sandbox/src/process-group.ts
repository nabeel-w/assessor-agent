/**
 * Process-group containment for the parse worker on Linux and macOS. The worker is spawned
 * detached, so it leads a new session and process group, and every kill goes to the whole group
 * with SIGKILL: a grandchild the worker started dies with it and cannot keep a pipe open or hold
 * memory after the parse is over.
 *
 * A grandchild that calls setsid itself leaves the group and escapes the kill; the data limit
 * the worker starts under (`os-limits.ts`) still bounds its memory. Windows has no process group:
 * there the worker's Job Object (`job-object.ts`) contains the tree instead.
 */

/** True where the worker runs in its own process group. */
export const usesProcessGroup = (platform: NodeJS.Platform = process.platform): boolean =>
  platform !== "win32";

/**
 * Groups of workers that are running, each with the function that tells its parse it was
 * cancelled. They are killed if the parent exits or is signalled first.
 */
const liveGroups = new Map<number, () => void>();
const FORWARDED_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/**
 * True for a pid that can lead a worker's group. Never 0 or 1: `kill(-0)` would signal the
 * parent's own group and `kill(-1)` every process the user owns (#86).
 */
export const isWorkerGroup = (pgid: number): boolean => Number.isSafeInteger(pgid) && pgid > 1;

function killGroup(pgid: number): void {
  if (!isWorkerGroup(pgid)) return;
  try {
    process.kill(-pgid, "SIGKILL");
  } catch {
    // The group is already empty.
  }
}

const killAllGroups = () => {
  for (const pgid of liveGroups.keys()) killGroup(pgid);
};

/**
 * A detached worker is out of the terminal's foreground group, so Ctrl-C no longer reaches it.
 * While any worker runs, a signal to the parent kills every worker group first and marks each
 * parse cancelled (so it is reported as `cancelled`, not `crashed`, when the app's own handler
 * keeps the parent running); if nothing else handles the signal, it is then raised again so the
 * parent ends as it would have.
 */
function onSignal(signal: NodeJS.Signals): void {
  const cancels = [...liveGroups.values()];
  killAllGroups();
  liveGroups.clear();
  uninstall();
  for (const cancel of cancels) cancel();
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
 * Tracks one worker's process group and returns the function that kills it: the whole group with
 * SIGKILL each time it is called (a later call finds the group empty), and it stops tracking the
 * group the first time. Call it on every exit path. `onCancel` runs when a signal to the parent
 * kills the group. A pid of 0 or 1 is never tracked or signalled.
 */
export function trackProcessGroup(
  pgid: number,
  onCancel: () => void = () => undefined,
): () => void {
  if (!isWorkerGroup(pgid)) return () => undefined;
  if (liveGroups.size === 0) install();
  liveGroups.set(pgid, onCancel);
  return () => {
    killGroup(pgid);
    if (liveGroups.delete(pgid) && liveGroups.size === 0) uninstall();
  };
}
