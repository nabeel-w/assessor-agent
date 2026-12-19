import { markdownCell } from "@aa/core";
import type { ReportBlock, ReportDraft } from "#src/report-model.ts";

/**
 * The report draft as Markdown (P6-T2): the marking first and last, the title, the draft notice
 * as a quote, then each section under its title (which carries the ASD template's section
 * number, #173), its subheadings one level down and its notes in italics. Every piece of text
 * goes through `markdownCell`, so client text can never open a heading, a link or a new cell.
 */

function blockMarkdown(block: ReportBlock): string {
  if (block.kind === "text") return markdownCell(block.text);
  if (block.kind === "note") return `_${markdownCell(block.text)}_`;
  if (block.kind === "heading") return `### ${markdownCell(block.text)}`;
  const line = (cells: readonly string[]) => `| ${cells.map(markdownCell).join(" | ")} |`;
  return [line(block.headers), line(block.headers.map(() => "---")), ...block.rows.map(line)].join(
    "\n",
  );
}

/** The whole draft, ending with one newline. */
export function reportMarkdown(draft: ReportDraft): string {
  const marking = `**${markdownCell(draft.marking)}**`;
  return `${[
    marking,
    `# ${markdownCell(draft.title)}`,
    `> ${markdownCell(draft.notice)}`,
    ...draft.sections.flatMap((section) => [
      `## ${markdownCell(section.title)}`,
      ...section.blocks.map(blockMarkdown),
    ]),
    marking,
  ].join("\n\n")}\n`;
}
