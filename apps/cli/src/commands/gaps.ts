import { aaError, err, type GapsReport, ok, type PlainDate, type Result } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import { ENGAGEMENT_HELP, JSON_HELP, parseDate } from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { type ExportTarget, exportOutputs, OUT_HELP, parseOut } from "#src/rules/export.ts";
import { draftedRequests, runGaps } from "#src/rules/gaps.ts";
import { renderGapsText } from "#src/rules/render.ts";
import { outputJson, today } from "#src/rules/task.ts";

const NEEDS_RULES_ONLY = aaError(
  "USER_INVALID_ARGUMENT",
  "aa gaps runs with --rules-only for now: its model step is not built yet",
);

async function gaps(
  opened: OpenEngagement,
  deps: CommandDeps,
  asOf: PlainDate,
  out: ExportTarget | undefined,
): Promise<Result<GapsReport>> {
  const run = await runGaps(opened, deps, asOf);
  if (!run.ok) return run;
  const outputs = [...run.value.rules, run.value.engineRecord];
  const exported =
    out === undefined ? ok(undefined) : await exportOutputs(opened, "gaps", outputs, out);
  if (!exported.ok) return exported;
  return ok({
    engagementId: opened.store.engagementId,
    rulesOnly: true,
    outputs: run.value.rules.map(outputJson),
    requests: draftedRequests(run.value),
    engineRecord: [...run.value.engineRecord.rows],
    ...(exported.value === undefined ? {} : { exported: exported.value }),
  });
}

/**
 * `aa gaps --rules-only --engagement <id> [--as-of <date>] [--out <file>] [--data-dir] [--json]`
 * (P3-T5; FR-25, FR-50): runs every deterministic rule over the engagement's evidence and rule
 * settings (`aa rules set`), with no model, then drafts a request for information from each gap,
 * linked to the controls it would resolve and ranked by how many. A rule whose setting is not
 * set is skipped and listed as such. `--out` writes every output and the engine record as
 * Markdown or XLSX where the assessor points it.
 */
export function registerGaps(program: Command, deps: CommandDeps): void {
  program
    .command("gaps")
    .description("find gaps and draft requests for information from the rules' output")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--rules-only", "run the deterministic rules alone, with no model")
    .option("--as-of <date>", "the day of the RFI chase list (default: today)", parseDate)
    .option("--out <file>", OUT_HELP, parseOut)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      if (options.rulesOnly !== true) {
        writeResult(err(NEEDS_RULES_ONLY), options, renderGapsText);
        return;
      }
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const asOf = options.asOf ?? today(deps.clock);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        gaps(opened, deps, asOf, options.out),
      );
      writeResult(result, options, renderGapsText);
    });
}
