import type { RssProbe } from "#src/rss.ts";

/** Failed samples in a row, while the child is alive, after which the watchdog gives up. */
export const MAX_FAILED_RSS_SAMPLES = 5;

export interface RssWatch {
  readonly pid: number;
  readonly maxRssBytes: number;
  readonly probe: RssProbe;
  readonly intervalMs: number;
  /** True while the watched process has not exited; checked before a failed sample counts. */
  readonly isAlive: () => boolean;
  /** Called once, the first time a sample is over the limit. */
  readonly onExceeded: () => void;
  /** Called once, when `MAX_FAILED_RSS_SAMPLES` samples in a row fail while the process is alive. */
  readonly onUnavailable: () => void;
}

/**
 * Samples a process's RSS until stopped, one sample at a time. It fails closed: it calls
 * `onExceeded` once when a sample is over the limit, and `onUnavailable` once when the probe
 * cannot read a process that is still alive several times in a row, so a broken probe never
 * leaves the child unwatched. A failed sample of a process that has exited does not count: on
 * Linux a process that has exited but is not yet reaped has no VmRSS line.
 */
export function watchRss(watch: RssWatch): () => void {
  let stopped = false;
  let failed = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = (callback: () => void) => {
    stopped = true;
    callback();
  };
  const sample = async () => {
    const rss = await watch.probe(watch.pid).catch(() => undefined);
    if (stopped) return;
    if (rss !== undefined && rss > watch.maxRssBytes) return stop(watch.onExceeded);
    if (rss !== undefined) failed = 0;
    else if (watch.isAlive()) failed += 1;
    if (failed >= MAX_FAILED_RSS_SAMPLES) return stop(watch.onUnavailable);
    timer = setTimeout(sample, watch.intervalMs);
  };
  timer = setTimeout(sample, 0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
