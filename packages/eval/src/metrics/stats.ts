import type { EvalDistribution, EvalRatio } from "@aa/core";

/** Six decimal places: enough for any ratio of the pack, and stable in a JSON golden file. */
export function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

export function ratio(hits: number, total: number): EvalRatio {
  return { hits, total, value: total === 0 ? null : round6(hits / total) };
}

/** Counts the items that pass `test`, out of all of them. */
export function ratioOf<T>(items: readonly T[], test: (item: T) => boolean): EvalRatio {
  return ratio(items.filter(test).length, items.length);
}

/** The nearest-rank percentile `p` (0 to 100) of sorted, non-empty values. */
function percentile(sorted: readonly number[], p: number): number {
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] ?? 0;
}

/** Mean, median, 95th percentile and maximum, or null for no values. */
export function distribution(values: readonly number[]): EvalDistribution | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((total, value) => total + value, 0);
  return {
    count: sorted.length,
    mean: round6(sum / sorted.length),
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    max: sorted[sorted.length - 1] ?? 0,
  };
}
