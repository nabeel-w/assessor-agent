import { type LintReport, type MatrixLintRow, ok, type Result } from "@aa/core";
import { lintErrors, matrixLint, type RuleOutput } from "@aa/rules";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { type ExportTarget, exportOutputs, OUT_HELP, parseOut } from "#src/rules/export.ts";
import { renderLintText } from "#src/rules/render.ts";
import { runRulesTask } from "#src/rules/task.ts";

async function lint(
  opened: OpenEngagement,
  out: ExportTarget | undefined,
): Promise<Result<LintReport>> {
  const run = await runRulesTask(opened, "lint", [matrixLint], {});
  if (!run.ok) return run;
  const output = run.value.rules[0] as RuleOutput<MatrixLintRow>;
  const outputs = [output, run.value.engineRecord];
  const exported =
    out === undefined ? ok(undefined) : await exportOutputs(opened, "lint", outputs, out);
  if (!exported.ok) return exported;
  return ok({
    engagementId: opened.store.engagementId,
    errors: lintErrors(output),
    problems: [...output.rows],
    ...(exported.value === undefined ? {} : { exported: exported.value }),
  });
}

/**
 * `aa lint --engagement <id> [--out <file>] [--data-dir] [--json]` (P3-T5; FR-48): the matrix
 * lint over every controls matrix in the evidence, with the firm's rule set if `aa rules set
 * --lint-rules` stored one. Exits 1 while any error remains, the errors that block `aa seal`.
 */
export function registerLint(program: Command, deps: CommandDeps): void {
  program
    .command("lint")
    .description("check the controls matrices in the evidence before QA")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--out <file>", OUT_HELP, parseOut)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        lint(opened, options.out),
      );
      writeResult(result, options, renderLintText);
      if (result.ok && result.value.errors > 0) process.exitCode = 1;
    });
}
