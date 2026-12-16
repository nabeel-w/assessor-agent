/**
 * Peak resident memory of a process and every process below it (the `aa` parent and its parse
 * children), sampled with `ps` on POSIX systems, for the memory budget test (BUILD-SPEC P6).
 */
function treeRssBytes(root: number): number {
  const ps = Bun.spawnSync(["ps", "-A", "-o", "pid=,ppid=,rss="], { stdout: "pipe" });
  const rows = new TextDecoder()
    .decode(ps.stdout)
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));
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
