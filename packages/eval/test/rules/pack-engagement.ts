import { syntheticSnapshot } from "@aa/controls/testing";
import type { EvalLabels } from "@aa/core";
import { loadRuleInput, type RuleInput } from "@aa/rules";
import type { EngagementStore } from "@aa/store";
import { tempDataRoot, unwrap } from "@aa/store/testing";
import { readLabels } from "#src/index.ts";
import { EVAL_ISM_VERSION, packEngagement } from "#src/matrix/engagement.ts";
import { LABELS_DIR } from "../support/pack/fixtures.ts";

/**
 * The synthetic pack ingested into a fresh engagement, as `aa ingest` would store it, but parsed
 * in process (the parsers the sandbox runs, without a child per file) to keep the test quick.
 * The rule input carries the pack's assessment date, expected documents and scope; no ISM
 * release is bundled yet (#21), so the pinned release is a synthetic one holding the controls
 * in scope, which is all the coverage labels assume of it.
 */

export { packPath } from "#src/pack.ts";

export interface PackRun {
  readonly labels: EvalLabels;
  readonly input: RuleInput;
  /** The unlocked engagement's store, for steps that read it as the guards do. */
  readonly store: EngagementStore;
}

export async function ingestPack(): Promise<PackRun> {
  const labels = unwrap(await readLabels(LABELS_DIR));
  const engagement = unwrap(
    await packEngagement(await tempDataRoot(), labels, "http://127.0.0.1:8080/v1"),
  );
  const { documents } = unwrap(await loadRuleInput(engagement.store));
  const { assessmentDate, expectedDocuments, classification, scope } = labels.pack;
  const release = syntheticSnapshot(
    EVAL_ISM_VERSION,
    scope.map((ismId) => ({ ismId })),
  );
  const input: RuleInput = {
    documents,
    documentSet: { assessmentDate, expectedDocuments },
    coverage: { release, classification, scope },
  };
  return { labels, input, store: engagement.store };
}
