import { syntheticSnapshot } from "@aa/controls/testing";
import type { EvalLabels } from "@aa/core";
import { loadRuleInput, type RuleContext, type RuleInput, saveSettings } from "@aa/rules";
import type { EngagementStore } from "@aa/store";
import { tempDataRoot, unwrap } from "@aa/store/testing";
import { readLabels } from "#src/index.ts";
import { EVAL_ISM_VERSION, type PackEngagement, packEngagement } from "#src/matrix/engagement.ts";
import { LABELS_DIR } from "../support/pack/fixtures.ts";

/**
 * The synthetic pack ingested into a fresh engagement, as `aa ingest` would store it, but parsed
 * in process (the parsers the sandbox runs, without a child per file) to keep the test quick.
 * The pack's assessment date, expected documents and scope are stored as the engagement's rule
 * settings, as `aa rules set` stores them, and the rule input is loaded with them. No ISM
 * release is bundled yet (#21), so the pinned release is a synthetic one holding the controls
 * in scope, which is all the coverage labels assume of it.
 */

export { packPath } from "#src/pack.ts";

export interface PackRun {
  readonly labels: EvalLabels;
  readonly input: RuleInput;
  /** The engagement, unlocked, for tests that store more (the RFI log). */
  readonly store: EngagementStore;
  /** Its session and open audit log, for tests that search or audit (the agent loop). */
  readonly engagement: PackEngagement;
  /** The context `input` was loaded with: the synthetic pinned release. */
  readonly context: RuleContext;
}

export async function ingestPack(): Promise<PackRun> {
  const labels = unwrap(await readLabels(LABELS_DIR));
  const engagement = unwrap(
    await packEngagement(await tempDataRoot(), labels, "http://127.0.0.1:8080/v1"),
  );
  const { assessmentDate, expectedDocuments, classification, scope } = labels.pack;
  unwrap(await saveSettings(engagement.store, { assessmentDate, expectedDocuments, scope }));
  const release = syntheticSnapshot(
    EVAL_ISM_VERSION,
    scope.map((ismId) => ({ ismId })),
  );
  const context: RuleContext = { coverage: { release, classification } };
  const input = unwrap(await loadRuleInput(engagement.store, context));
  return { labels, input, store: engagement.store, engagement, context };
}
