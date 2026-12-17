import type { AssetReader } from "@aa/assets";
import { bundledVersions, compareIsmVersions, type IsmSnapshot, loadSnapshot } from "@aa/controls";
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
  type Rule,
  type RuleContext,
  type RuleOutput,
  runTask,
  type TaskRun,
} from "@aa/rules";
import type { OpenEngagement } from "#src/engagement/session.ts";

/**
 * What `aa gaps --rules-only`, `aa rfi` and `aa lint` share (P3-T5): the rule context of an open
 * engagement (its pinned ISM release and the chase-list day), a rules-only run of the task's
 * rules over the stored evidence and settings, audited by counts, and the JSON form of an output.
 */

/** Today's date where the assessor is, the default day of the RFI chase list. */
export const today = (clock: ClockPort): PlainDate =>
  clock.now().toZonedDateTimeISO(Temporal.Now.timeZoneId()).toPlainDate().toString();

/**
 * The pinned release and the bundled releases before it (FR-43). A pinned release this build
 * does not bundle gives no coverage input, so the coverage check is skipped and says so.
 */
function coverageOf(opened: OpenEngagement, assets: AssetReader): Result<RuleContext["coverage"]> {
  const { ismVersion, classification } = opened.manifest;
  const versions = bundledVersions(assets);
  if (!versions.ok) return versions;
  if (!versions.value.includes(ismVersion)) return ok(undefined);
  const releases: IsmSnapshot[] = [];
  for (const version of versions.value.filter((v) => compareIsmVersions(v, ismVersion) <= 0)) {
    const snapshot = loadSnapshot(assets, version);
    if (!snapshot.ok) return snapshot;
    releases.push(snapshot.value);
  }
  const release = releases.pop() as IsmSnapshot;
  return ok({ release, earlier: releases, classification });
}

/** The engagement's rule context: its pinned release, and `asOf` for the RFI chase list. */
export function ruleContext(
  opened: OpenEngagement,
  assets: AssetReader,
  asOf: PlainDate,
): Result<RuleContext> {
  const coverage = coverageOf(opened, assets);
  return coverage.ok ? ok({ coverage: coverage.value, asOf }) : coverage;
}

/**
 * Runs `rules` rules-only (FR-50) over the engagement's evidence and settings, and records
 * `rules.ran` with counts only.
 */
export async function runRulesTask(
  opened: OpenEngagement,
  task: RulesTask,
  rules: readonly Rule[],
  context: RuleContext,
): Promise<Result<TaskRun<never>>> {
  const input = await loadRuleInput(opened.store, context);
  if (!input.ok) return input;
  const run = await runTask(rules, input.value, { rulesOnly: true });
  if (!run.ok) return run;
  const outputs = run.value.rules;
  const skipped = outputs.filter((output) => output.skippedFor !== undefined).length;
  const audited = await opened.log.append("assessor", {
    action: "rules.ran",
    payload: {
      task,
      done: outputs.length - skipped,
      skipped,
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
  findings: [...output.findings],
  rows: [...output.rows],
});
