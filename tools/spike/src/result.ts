/** One verdict per verify item, as the P0-T5 acceptance criteria ask. */
export type Status = "pass" | "fail" | "workaround";

export interface Outcome {
  status: Status;
  /** What was checked and what came back. Never holds a secret value. */
  detail: string;
}

export interface SpikeItem {
  name: string;
  run: () => Promise<Outcome>;
}

export interface SpikeResult extends Outcome {
  item: string;
  platform: NodeJS.Platform;
  arch: string;
  /** How the spike ran: `bun` (from source), `compiled`, or a labelled variant such as `bun+gnome-keyring`. */
  mode: string;
  durationMs: number;
}

/** Items that can block on an OS prompt (a keychain dialog) must not hang the runner. */
export const ITEM_TIMEOUT_MS = 60_000;

export function errorMessage(err: unknown): string {
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? `${code}: ${err.message}` : err.message;
  }
  return String(err);
}

function timeout(ms: number): Promise<Outcome> {
  return new Promise((resolve) => {
    setTimeout(() => resolve({ status: "fail", detail: `timed out after ${ms} ms` }), ms).unref();
  });
}

/** Runs one item, turning a throw or a timeout into a `fail` so one item never stops the others. */
export async function runItem(
  item: SpikeItem,
  mode: string,
  timeoutMs = ITEM_TIMEOUT_MS,
): Promise<SpikeResult> {
  const started = performance.now();
  let outcome: Outcome;
  try {
    outcome = await Promise.race([item.run(), timeout(timeoutMs)]);
  } catch (err) {
    outcome = { status: "fail", detail: `threw: ${errorMessage(err)}` };
  }
  return {
    item: item.name,
    platform: process.platform,
    arch: process.arch,
    mode,
    status: outcome.status,
    detail: outcome.detail,
    durationMs: Math.round(performance.now() - started),
  };
}

/** Median of a non-empty list of timings, rounded to whole milliseconds. */
export function medianMs(samples: readonly number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 0
      ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
      : (sorted[mid] ?? 0);
  return Math.round(value);
}

/** Times `fn` `runs` times and returns each duration in milliseconds. */
export async function timeRuns(runs: number, fn: () => unknown): Promise<number[]> {
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const started = performance.now();
    await fn();
    samples.push(performance.now() - started);
  }
  return samples;
}

/** A pass when every check holds, otherwise a fail naming the checks that did not. */
export function fromChecks(checks: Record<string, boolean>, context: string): Outcome {
  const failed = Object.entries(checks)
    .filter(([, ok]) => !ok)
    .map(([name]) => name);
  if (failed.length === 0) return { status: "pass", detail: context };
  return { status: "fail", detail: `${context}; failed checks: ${failed.join(", ")}` };
}
