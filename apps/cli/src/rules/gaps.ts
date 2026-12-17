import type { GapRequestRow, PlainDate, Result } from "@aa/core";
import { gapRequests, RULES, type TaskRun } from "@aa/rules";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";
import { ruleContext, runRulesTask } from "#src/rules/task.ts";

/** Every rule, then the requests drafted from their gaps (FR-25): what `aa gaps` runs. */
export const GAP_RULES = [...RULES, gapRequests];

/** The rules-only gap task over the open engagement, as of `asOf` (the RFI chase list's day). */
export async function runGaps(
  opened: OpenEngagement,
  deps: CommandDeps,
  asOf: PlainDate,
): Promise<Result<TaskRun<never>>> {
  const context = ruleContext(opened, deps.assets, asOf);
  return context.ok ? runRulesTask(opened, "gaps", GAP_RULES, context.value) : context;
}

/** The requests `runGaps` drafted, ranked. */
export const draftedRequests = (run: TaskRun<never>): GapRequestRow[] =>
  [
    ...(run.rules.find((output) => output.engine === gapRequests.engine)?.rows ?? []),
  ] as GapRequestRow[];
