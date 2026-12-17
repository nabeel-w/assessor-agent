import { err, type Result } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { idleMinutes } from "#src/engagement/idle.ts";
import { withEngagement } from "#src/engagement/session.ts";
import { ENGAGEMENT_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { NO_TERMINAL } from "#src/prompt/prompter.ts";
import { assessorName, NEEDS_TERMINAL, renderReviewText, runReview } from "#src/review/run.ts";

/** The assessor's name: `--assessor`, else asked at the terminal. */
async function nameFrom(given: string | undefined, deps: CommandDeps): Promise<Result<string>> {
  if (given !== undefined) return assessorName(given);
  if (!deps.prompter.interactive) return err(NO_TERMINAL);
  const typed = await deps.prompter.text({
    message: "Your name, recorded with each decision",
    validate: (value) => (assessorName(value).ok ? undefined : "Type your name on one line"),
  });
  return typed.ok ? assessorName(typed.value) : typed;
}

/**
 * `aa review --engagement <id> [--assessor <name>] [--data-dir]` (P5-T5; FR-30, FR-31): the
 * review screen. The assessor moves through the controls in scope, reads each proposal beside
 * the evidence it cites (the quoted spans highlighted) and accepts, edits or rejects it with a
 * reason, keyboard only. Each action is recorded as the assessor's decision and a memory item;
 * the agent never overwrites one, and a later proposal shows beside it as a suggestion.
 *
 * It needs a terminal for input and output: with stdin or stdout redirected, or with `--json`,
 * it refuses with exit 1 (USER_INVALID_ARGUMENT) before the engagement is unlocked. After 15
 * minutes with no key (`AA_IDLE_LOCK_MINUTES` changes it) the engagement locks and the screen
 * closes (P6-T4).
 */
export function registerReview(program: Command, deps: CommandDeps): void {
  program
    .command("review")
    .description("review the proposals: accept, edit or reject each, keyboard only")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--assessor <name>", "your name, recorded with each decision; without it, aa asks")
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", "refused: the review screen is interactive (exit 1)")
    .action(async (options) => {
      const usable = options.json !== true && deps.reviewTerminal.interactive;
      const assessor = usable ? await nameFrom(options.assessor, deps) : err(NEEDS_TERMINAL);
      if (!assessor.ok) return reportError(assessor.error, options);
      const idle = idleMinutes(deps.env);
      if (!idle.ok) return reportError(idle.error, options);
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        runReview(opened, deps, { assessor: assessor.value, idleMinutes: idle.value }),
      );
      writeResult(result, options, renderReviewText);
    });
}
