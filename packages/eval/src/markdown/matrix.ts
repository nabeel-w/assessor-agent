import type { MatrixResult } from "@aa/core";
import { HEADLINE_METRICS } from "#src/headline.ts";
import { formatValue, idList, runRows, table } from "#src/markdown/format.ts";

/**
 * The matrix's comparison table (P4-T3 acceptance): one column per entry, with what made its run
 * (tier, model, server version, prompt versions) and every headline metric; then each entry
 * against the first, with the release gate's verdict.
 */
export function matrixMarkdown(result: MatrixResult): string {
  const { entries } = result;
  const header = ["", ...entries.map((entry) => entry.label)];
  const columns = entries.map((entry) => runRows(entry.report.run));
  const made = (columns[0] ?? [])
    .map(([name = ""], row) => [name, ...columns.map((column) => column[row]?.[1] ?? "")])
    .filter(([name]) => name !== "Run");
  const metrics = HEADLINE_METRICS.map((metric) => [
    metric.title,
    ...entries.map((entry) => formatValue(metric.unit, metric.read(entry.report))),
  ]);
  const rows = [["Tier", ...entries.map((entry) => entry.tier)], ...made, ...metrics];
  const first = entries[0]?.label ?? "";
  const compared = entries.flatMap(({ label, comparedWithFirst: c }) =>
    c === null
      ? []
      : [[label, c.releaseBlocked ? "blocked" : "passed", idList(c.fixed), idList(c.broken)]],
  );
  const sections = [
    `# Model matrix: ${entries.length} ${entries.length === 1 ? "entry" : "entries"} on ${result.controls.length} controls`,
    ...(result.dryRun
      ? ["**Dry run.** No model was called; every control has the stand-in proposal."]
      : []),
    `Controls: ${idList(result.controls)}`,
    table(header, rows),
    ...(compared.length === 0
      ? []
      : [
          `## Compared with ${first}`,
          table(["Entry", "Release gate", "Came right", "Went wrong"], compared),
        ]),
  ];
  return `${sections.join("\n\n")}\n`;
}
