import {
  bundledVersions,
  compareIsmVersions,
  type IsmSnapshot,
  type IsmSource,
  loadSnapshot,
} from "@aa/controls";
import {
  type ClockPort,
  ok,
  type PlainDate,
  type Result,
  type RuleOutputJson,
  type RulesTask,
} from "@aa/core";
import {
  loadRuleInput,
  type ModelStep,
  type Rule,
  type RuleContext,
  type RuleOutput,
  runTask,
  type TaskRun,
} from "@aa/rules";
import type { OpenEngagement } from "#src/engagement/session.ts";

/**
 * What `aa gaps`, `aa rfi` and `aa map` share (P3-T5, P5-T4): the rule context of an open
 * engagement (its pinned ISM release and the chase-list day), a run of the task's rules over the
 * stored evidence and settings and then its model step if any, audited by counts, and the JSON
 * form of an output.
 */

/** Today's date where the assessor is, the default day of the RFI chase list. */
export const today = (clock: ClockPort): PlainDate =>
  clock.now().toZonedDateTimeISO(Temporal.Now.timeZoneId()).toPlainDate().toString();

/**
 * The pinned release and the bundled releases before it (FR-43). A pinned release this build
 * does not bundle gives no coverage input, so the coverage check is skipped and says so.
 */
function coverageOf(opened: OpenEngagement, source: IsmSource): Result<RuleContext["coverage"]> {
  const { ismVersion, classification } = opened.manifest;
  const versions = bundledVersions(source.assets);
  if (!versions.ok) return versions;
  if (!versions.value.includes(ismVersion)) return ok(undefined);
  const releases: IsmSnapshot[] = [];
  for (const version of versions.value.filter((v) => compareIsmVersions(v, ismVersion) <= 0)) {
    const snapshot = loadSnapshot(source, version);
    if (!snapshot.ok) return snapshot;
    releases.push(snapshot.value);
  }
  const release = releases.pop() as IsmSnapshot;
  return ok({ release, earlier: releases, classification });
}

/** The engagement's rule context: its pinned release, and `asOf` for the RFI chase list. */
export function ruleContext(
  opened: OpenEngagement,
  source: IsmSource,
  asOf: PlainDate,
): Result<RuleContext> {
  const coverage = coverageOf(opened, source);
  return coverage.ok ? ok({ coverage: coverage.value, asOf }) : coverage;
}

/**
 * Runs `rules` over the engagement's evidence and settings, then `model` if given (rules-only
 * without it, FR-50), and records `rules.ran` with counts only.
 */
export async function runRulesTask<T = never>(
  opened: OpenEngagement,
  task: RulesTask,
  rules: readonly Rule[],
  context: RuleContext,
  model?: ModelStep<T>,
): Promise<Result<TaskRun<T>>> {
  const input = await loadRuleInput(opened.store, context);
  if (!input.ok) return input;
  const run = await runTask(rules, input.value, { model, rulesOnly: model === undefined });
  if (!run.ok) return run;
  const outputs = run.value.rules;
  const skipped = outputs.filter((output) => output.skippedFor !== undefined).length;
  const failed = outputs.filter((output) => output.failed === true).length;
  const audited = await opened.log.append("assessor", {
    action: "rules.ran",
    payload: {
      task,
      done: outputs.length - skipped - failed,
      skipped,
      ...(failed === 0 ? {} : { failed }),
      findings: outputs.reduce((sum, output) => sum + output.findings.length, 0),
    },
  });
  return audited.ok ? run : audited;
}

/** A rule output as `--json` prints it. */
export const outputJson = (output: RuleOutput): RuleOutputJson => ({
  ruleId: output.ruleId,
  title: output.title,
  engine: output.engine,
  ...(output.skippedFor === undefined ? {} : { skippedFor: output.skippedFor }),
  ...(output.failed === true ? { failed: true as const } : {}),
  findings: [...output.findings],
  rows: [...output.rows],
});
