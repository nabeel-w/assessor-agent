import type { ControlMetrics, EvalFinding, EvalReport, FindingMetrics } from "@aa/core";
import { HEADLINE_METRICS } from "#src/headline.ts";
import {
  formatCounts,
  formatValue,
  idList,
  oneLine,
  runRows,
  table,
} from "#src/markdown/format.ts";

function labelsLine(report: EvalReport): string {
  const { labels } = report;
  const sign =
    labels.signOff.status === "signed"
      ? `signed off by ${labels.signOff.reviewer} on ${labels.signOff.date}`
      : "not yet signed off by the assessor adviser, so this report does not gate a release";
  return `${labels.organisation}: ${labels.controls} controls and ${labels.findings} rule findings, ${sign}`;
}

function headline(report: EvalReport): string {
  return table(
    ["Metric", "Value", "Counts"],
    HEADLINE_METRICS.map((m) => [
      m.title,
      formatValue(m.unit, m.read(report)),
      formatCounts(m.ratio?.(report)),
    ]),
  );
}

function controlsSection(controls: ControlMetrics): string[] {
  const disagreements =
    controls.disagreements.length === 0
      ? "Every scored control agrees with its label."
      : table(
          ["Control", "Expected", "Produced"],
          controls.disagreements.map((d) => [d.ismId, d.expected, d.produced ?? "no outcome"]),
        );
  const guards = table(
    ["Guard", "Failed", "Checks"],
    controls.guardsByName.map((g) => [
      g.guard,
      formatValue("ratio", g.failures.value),
      String(g.failures.total),
    ]),
  );
  return [
    "## Controls",
    [
      `- Scored: ${controls.scored.length}`,
      `- Missing from the run: ${idList(controls.missing)}`,
      `- Not labelled (ignored): ${idList(controls.unlabelled)}`,
      `- "Effective" with no citation: ${controls.unsupportedEffective}`,
      `- No proposal (failed): ${formatCounts(controls.failed)}`,
    ].join("\n"),
    "### Outcome disagreements",
    disagreements,
    "### Guards",
    guards,
  ];
}

const findingList = (findings: readonly EvalFinding[]) =>
  findings.length === 0
    ? "None."
    : findings
        .map((f) => `- ${f.ruleId} ${f.kind}: \`${oneLine(f.subject).replace(/`/g, "'")}\``)
        .join("\n");

function findingsSection(findings: FindingMetrics): string[] {
  return [
    "## Rule findings",
    table(
      ["Rule", "Recall", "Precision"],
      findings.byRule.map((r) => [
        r.ruleId,
        `${formatValue("ratio", r.recall.value)} (${formatCounts(r.recall)})`,
        `${formatValue("ratio", r.precision.value)} (${formatCounts(r.precision)})`,
      ]),
    ),
    "### Missed",
    findingList(findings.missed),
    "### Not in the labels",
    findingList(findings.unexpected),
  ];
}

/** The report as Markdown, for a pull request or a build artefact. */
export function reportMarkdown(report: EvalReport): string {
  const sections = [
    `# Evaluation report: ${oneLine(report.run.label)}`,
    table(["", ""], [...runRows(report.run), ["Labels", labelsLine(report)]]),
    "## Headline metrics",
    headline(report),
    ...(report.controls === null ? [] : controlsSection(report.controls)),
    ...(report.findings === null ? [] : findingsSection(report.findings)),
  ];
  return `${sections.join("\n\n")}\n`;
}
