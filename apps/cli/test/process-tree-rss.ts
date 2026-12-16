/**
 * The processes below a process (the `aa` parent and its parse children) and their resident
 * memory, read with `ps` on POSIX systems, for the memory budget and Ctrl-C tests (BUILD-SPEC P6).
 */

/** Every process as `[pid, ppid, rss in KiB]`. */
function processRows(): number[][] {
  const ps = Bun.spawnSync(["ps", "-A", "-o", "pid=,ppid=,rss="], { stdout: "pipe" });
  return new TextDecoder()
    .decode(ps.stdout)
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));
}

/** `root` and every process below it, in `rows`. */
function treeOf(root: number, rows: readonly number[][]): Set<number> {
  const tree = new Set([root]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [pid = 0, ppid = 0] of rows) {
      if (tree.has(ppid) && !tree.has(pid)) {
        tree.add(pid);
        grew = true;
      }
    }
  }
  return tree;
}

function treeRssBytes(root: number): number {
  const rows = processRows();
  const tree = treeOf(root, rows);
  // ps reports RSS in KiB.
  return rows.reduce((sum, [pid = 0, , rss = 0]) => sum + (tree.has(pid) ? rss * 1024 : 0), 0);
}

/** Samples the tree under `pid` every `everyMs` until `done` settles; returns the peak seen. */
export async function peakTreeRss(pid: number, done: Promise<unknown>, everyMs = 100) {
  let peak = 0;
  let finished = false;
  void done.finally(() => {
    finished = true;
  });
  while (!finished) {
    peak = Math.max(peak, treeRssBytes(pid));
    await Bun.sleep(everyMs);
  }
  return peak;
}

/**
 * Waits until `pid` has a child process (for `aa ingest`, its `aa __parse` worker): the parse of
 * a file is under way. Throws if none starts within `timeoutMs`.
 */
export async function childStarted(pid: number, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (processRows().some(([, ppid]) => ppid === pid)) return;
    await Bun.sleep(5);
  }
  throw new Error(`no child of ${pid} started within ${timeoutMs} ms`);
}
