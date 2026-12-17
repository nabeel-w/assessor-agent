import type { Cell, RuleOutput, Table } from "#src/rule.ts";
import { engineText, findingsTable, skippedText } from "#src/views/tables.ts";

/**
 * The Markdown view of rule outputs: for each, a heading, the engine that produced it (FR-50),
 * its findings and its table. Cells are client text, so every character Markdown or HTML would
 * act on is escaped and line breaks become spaces: a cell can never break out of its table.
 */

const MARKDOWN_SPECIALS = /[\\`*_[\]<>|#]/g;

/** A cell as Markdown table text: escaped, on one line; empty for `undefined`. */
export function markdownCell(cell: Cell): string {
  if (cell === undefined) return "";
  if (typeof cell === "boolean") return cell ? "yes" : "no";
  return String(cell)
    .replace(/\s+/g, " ")
    .trim()
    .replace(MARKDOWN_SPECIALS, (special) => `\\${special}`);
}

function markdownTable(table: Table): string {
  const line = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  return [
    line(table.headers.map(markdownCell)),
    line(table.headers.map(() => "---")),
    ...table.rows.map((row) => line(row.map(markdownCell))),
  ].join("\n");
}

function outputMarkdown(output: RuleOutput): string {
  return [
    `## ${markdownCell(output.title)} (${output.ruleId})`,
    `Produced by: ${engineText(output.engine)}`,
    ...[skippedText(output)].filter((line) => line !== undefined),
    "### Findings",
    output.findings.length === 0 ? "No findings." : markdownTable(findingsTable(output.findings)),
    `### ${markdownCell(output.title)}`,
    output.table.rows.length === 0 ? "No rows." : markdownTable(output.table),
  ].join("\n\n");
}

/** The Markdown view of `outputs`, one section each, in order. */
export const toMarkdown = (outputs: readonly RuleOutput[]): string =>
  `${outputs.map(outputMarkdown).join("\n\n")}\n`;
