import { byCodeUnit, type EvalRatio, type EvalRunInfo } from "@aa/core";
import type { MetricUnit } from "#src/headline.ts";

const MIB = 1024 * 1024;

/** Text on one line: every run of line breaks becomes a space. */
export function oneLine(text: string): string {
  return text.replace(/[\r\n]+/g, " ");
}

/** Text for a Markdown table cell: on one line, with `|` and `\` escaped. */
export function cell(text: string): string {
  return oneLine(text).replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
}

/** A Markdown table from a header row and body rows; every cell is escaped. */
export function table(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]) => `| ${cells.map(cell).join(" | ")} |`;
  return [line(header), `|${header.map(() => "---").join("|")}|`, ...rows.map(line)].join("\n");
}

/** A metric's value in its unit, or "not measured". */
export function formatValue(unit: MetricUnit, value: number | null): string {
  if (value === null) return "not measured";
  if (unit === "ratio") return `${(value * 100).toFixed(1)}%`;
  if (unit === "ms") return `${Math.round(value)} ms`;
  return `${(value / MIB).toFixed(1)} MiB`;
}

/** A change in a metric, signed: percentage points for a ratio. */
export function formatDelta(unit: MetricUnit, delta: number | null): string {
  if (delta === null) return "";
  const sign = delta > 0 ? "+" : delta < 0 ? "-" : "±";
  const size = Math.abs(delta);
  if (unit === "ratio") return `${sign}${(size * 100).toFixed(1)} pp`;
  if (unit === "ms") return `${sign}${Math.round(size)} ms`;
  return `${sign}${(size / MIB).toFixed(1)} MiB`;
}

export function formatCounts(ratio: EvalRatio | undefined): string {
  return ratio === undefined ? "" : `${ratio.hits} of ${ratio.total}`;
}

/** A list of ids, or "none". */
export function idList(ids: readonly string[]): string {
  return ids.length === 0 ? "none" : ids.join(", ");
}

/** The rows that say what made a run. */
export function runRows(run: EvalRunInfo): string[][] {
  const prompts = Object.entries(run.promptVersions)
    .sort(([a], [b]) => byCodeUnit(a, b))
    .map(([name, version]) => `${name} ${version}`);
  return [
    ["Run", run.label],
    ["Provider", run.provider ?? "none (rules only)"],
    ["Model", run.model ?? "none (rules only)"],
    ["Server version", run.serverVersion ?? "not reported"],
    ["Prompt versions", idList(prompts)],
    ["Started", run.startedAt],
  ];
}
