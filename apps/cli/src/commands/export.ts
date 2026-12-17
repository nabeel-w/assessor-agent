import { CLASSIFICATION_MARKING, type ExportReport } from "@aa/core";
import { exportEngagement } from "@aa/export";
import type { Command } from "@commander-js/extra-typings";
import { row } from "#src/audit/render.ts";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { withEngagement } from "#src/engagement/session.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

/** Plain-text `aa export`: what the matrix holds, where it is kept and whether it left. */
export function renderExportText(report: ExportReport): string {
  const lines = [
    `Built the controls matrix of engagement ${report.engagementId} from assessor decisions\n`,
    row("rows", `${report.rows} decided controls (ISM ${report.ismVersion})`),
  ];
  if (report.undecided > 0) {
    lines.push(row("left out", `${report.undecided} controls in scope with no decision yet`));
  }
  lines.push(row("marking", CLASSIFICATION_MARKING[report.label]));
  lines.push(row("files", report.files.join(", ")));
  lines.push(
    report.written
      ? "  Written in clear to the new folder given with --out; the copies in the engagement stay encrypted.\n"
      : "  Stored encrypted in the engagement. Write them out with: aa export --out <new folder>\n",
  );
  return lines.join("");
}

/**
 * `aa export --engagement <id> [--partial] [--out <folder>]` (P6-T1, FR-32): builds the controls
 * matrix (XLSX and CSV) from the assessors' decisions only (principle P4) and keeps it encrypted
 * in the engagement, recorded as `export.stored`. A control with only a proposal is never a row:
 * while any control in scope is undecided the export is refused (exit 1), unless `--partial`.
 * With `--out`, the stored exports are then written in clear to a new folder, recorded as
 * `export.written`.
 */
export function registerExport(program: Command, deps: CommandDeps): void {
  program
    .command("export")
    .description("build the controls matrix from assessor decisions; with --out, write it out")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--out <folder>", "a new folder for the exports in clear (its parent must exist)")
    .option("--partial", "export the decided controls even though some in scope are undecided")
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        exportEngagement({
          store: opened.store,
          log: opened.log,
          source: deps,
          clock: deps.clock,
          partial: options.partial === true,
          out: options.out,
        }),
      );
      writeResult(result, options, renderExportText);
    });
}
