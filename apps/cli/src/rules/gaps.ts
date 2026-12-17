import type { GapRequestRow, PlainDate, Result } from "@aa/core";
import { gapRequests, type ModelStep, RULES, type RuleOutput, type TaskRun } from "@aa/rules";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { CommandDeps } from "#src/program.ts";
import { ruleContext, runRulesTask } from "#src/rules/task.ts";

/** Every rule, then the requests drafted from their gaps (FR-25): what `aa gaps` runs. */
export const GAP_RULES = [...RULES, gapRequests];

/**
 * The gap task over the open engagement, as of `asOf` (the RFI chase list's day): the rules, then
 * `model` when given (without it, rules only).
 */
export async function runGaps<T = never>(
  opened: OpenEngagement,
  deps: CommandDeps,
  asOf: PlainDate,
  model?: ModelStep<T>,
): Promise<Result<TaskRun<T>>> {
  const context = ruleContext(opened, deps, asOf);
  return context.ok ? runRulesTask(opened, "gaps", GAP_RULES, context.value, model) : context;
}

/** The requests the gap rules drafted, ranked. */
export const draftedRequests = (outputs: readonly RuleOutput[]): GapRequestRow[] =>
  [
    ...(outputs.find((output) => output.engine === gapRequests.engine)?.rows ?? []),
  ] as GapRequestRow[];
