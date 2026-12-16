import type { EvalComparison } from "@aa/core";
import { HEADLINE_METRICS } from "#src/headline.ts";
import { formatDelta, formatValue, idList, oneLine, runRows, table } from "#src/markdown/format.ts";

/** The comparison as Markdown: base and head side by side, then the controls that changed. */
export function comparisonMarkdown(comparison: EvalComparison): string {
  const { base, head } = comparison;
  const baseRows = runRows(base);
  const headRows = runRows(head);
  const runs = table(
    ["", "Base", "Head"],
    baseRows.map(([name = "", value = ""], i) => [name, value, headRows[i]?.[1] ?? ""]),
  );
  const metrics = table(
    ["Metric", "Base", "Head", "Change", "Verdict"],
    comparison.metrics.map((m) => {
      const spec = HEADLINE_METRICS.find((h) => h.id === m.metric);
      const unit = spec?.unit ?? "ratio";
      return [
        spec?.title ?? m.metric,
        formatValue(unit, m.base),
        formatValue(unit, m.head),
        formatDelta(unit, m.delta),
        m.verdict,
      ];
    }),
  );
  const gate = comparison.releaseBlocked
    ? '**Release gate: blocked.** Head is worse than base on the false "Effective" rate or citation precision.'
    : '**Release gate: passed.** Head is no worse than base on the false "Effective" rate and citation precision.';
  const sections = [
    `# Evaluation comparison: ${oneLine(base.label)} to ${oneLine(head.label)}`,
    runs,
    gate,
    metrics,
    "## Controls that came right",
    idList(comparison.fixed),
    "## Controls that went wrong",
    idList(comparison.broken),
  ];
  return `${sections.join("\n\n")}\n`;
}
