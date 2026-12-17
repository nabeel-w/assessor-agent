import type { TierDefault, TuningResult } from "@aa/core";
import { HEADLINE_METRICS } from "#src/headline.ts";
import { formatValue, idList, table } from "#src/markdown/format.ts";

const defaultText = (choice: TierDefault) =>
  choice.mode === "rules-only" ? "rules only" : (choice.model ?? "any model the suite passes");

/**
 * The tuning results as Markdown (P5-T6): one row per model and prompt version with its ratio
 * metrics, then each tier's default and why every candidate was or was not chosen.
 */
export function tuningMarkdown(result: TuningResult): string {
  const metrics = HEADLINE_METRICS.filter(
    (metric) => metric.id in (result.cells[0]?.metrics ?? {}),
  );
  const cells = result.cells.map((c) => [
    c.label,
    c.tier,
    c.model ?? "none",
    c.prompt,
    ...metrics.map((metric) => formatValue("ratio", c.metrics[metric.id] ?? null)),
  ]);
  const picks = result.picks.map(({ tier, default: choice, considered }) => [
    tier,
    defaultText(choice),
    choice.prompt,
    choice.status,
    choice.basis,
    idList(considered.map((c) => `${c.label} ${c.prompt}: ${idList(c.reasons)}`)),
  ]);
  const sections = [
    `# Tuning: ${result.cells.length} runs on ${result.controls.length} controls`,
    ...(result.dryRun
      ? ["**Dry run.** No model was called; these numbers justify no default."]
      : []),
    `Controls: ${idList(result.controls)}`,
    table(["Entry", "Tier", "Model", "Prompt", ...metrics.map((m) => m.title)], cells),
    "## Defaults per tier",
    table(["Tier", "Default", "Prompt", "Status", "Basis", "Candidates and reasons"], picks),
  ];
  return `${sections.join("\n\n")}\n`;
}
