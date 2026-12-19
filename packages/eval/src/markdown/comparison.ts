import type { EvalComparison } from "@aa/core";
import { HEADLINE_METRICS } from "#src/headline.ts";
import { formatDelta, formatValue, idList, oneLine, runRows, table } from "#src/markdown/format.ts";

const MISMATCH_TEXT = {
  labels: "other labels",
  scope: "another control scope (such as a smoke subset against a full run)",
} as const;

/** The release gate's verdict, why, and whether it binds (#130). */
function gateText(comparison: EvalComparison): string {
  const titles = comparison.notMeasured.map(
    (id) => HEADLINE_METRICS.find((h) => h.id === id)?.title ?? id,
  );
  const verdict = !comparison.releaseBlocked
    ? '**Release gate: passed.** Head is no worse than base on the false "Effective" rate and citation precision.'
    : titles.length > 0
      ? `**Release gate: blocked.** Head does not measure ${titles.join(" or ")}.`
      : '**Release gate: blocked.** Head is worse than base on the false "Effective" rate or citation precision.';
  const notes = [
    ...(comparison.mismatch.length > 0
      ? [
          `The two runs were scored on ${comparison.mismatch.map((m) => MISMATCH_TEXT[m]).join(" and ")}, so the changes below do not measure a change in the model.`,
        ]
      : []),
    ...(comparison.gateApplies
      ? []
      : [
          "This verdict does not bind: both runs must be scored on the same signed-off labels and control scope.",
        ]),
  ];
  return [verdict, ...notes].join(" ");
}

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
  const sections = [
    `# Evaluation comparison: ${oneLine(base.label)} to ${oneLine(head.label)}`,
    runs,
    gateText(comparison),
    metrics,
    "## Controls that came right",
    idList(comparison.fixed),
    "## Controls that went wrong",
    idList(comparison.broken),
  ];
  return `${sections.join("\n\n")}\n`;
}
