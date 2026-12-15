import type { RssProbe } from "#src/rss.ts";

export interface RssWatch {
  readonly pid: number;
  readonly maxRssBytes: number;
  readonly probe: RssProbe;
  readonly intervalMs: number;
  /** Called once, the first time a sample is over the limit. */
  readonly onExceeded: () => void;
}

/**
 * Samples a process's RSS until stopped, one sample at a time, and calls `onExceeded` once when
 * a sample is over the limit. Returns the function that stops it. A failed sample is skipped.
 */
export function watchRss(watch: RssWatch): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const sample = async () => {
    const rss = await watch.probe(watch.pid).catch(() => undefined);
    if (stopped) return;
    if (rss !== undefined && rss > watch.maxRssBytes) {
      stopped = true;
      watch.onExceeded();
      return;
    }
    timer = setTimeout(sample, watch.intervalMs);
  };
  timer = setTimeout(sample, 0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
