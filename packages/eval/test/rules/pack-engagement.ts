import { auditedEngagement, unwrap } from "@aa/audit/testing";
import { syntheticSnapshot } from "@aa/controls/testing";
import { aaError, type EvalLabels, err, MiB, type ParseOutput, type Result } from "@aa/core";
import { evidenceParser, ingestEvidence } from "@aa/ingest";
import { createParsers, mediaTypeForName } from "@aa/parse";
import { loadRuleInput, type RuleContext, type RuleInput, saveSettings } from "@aa/rules";
import { ENGAGEMENT_TABLE, type EngagementStore } from "@aa/store";
import { readLabels } from "#src/index.ts";
import { LABELS_DIR, PACK_DIR } from "../support/pack/fixtures.ts";

/**
 * The synthetic pack ingested into a fresh engagement, as `aa ingest` would store it, but parsed
 * in process (the parsers the sandbox runs, without a child per file) to keep the test quick.
 * Stored paths start with the pack folder's name; `packPath` takes it off for the labels.
 * The pack's assessment date, expected documents and scope are stored as the engagement's rule
 * settings, as `aa rules set` stores them, and the rule input is loaded with them. No ISM
 * release is bundled yet (#21), so the pinned release is a synthetic one holding the controls
 * in scope, which is all the coverage labels assume of it.
 */

const PACK_FOLDER = "pack/";

const parsers = new Map(createParsers().map((parser) => [parser.mediaType, parser]));

const inProcessParser = evidenceParser(
  async ({ mediaType, bytes }): Promise<Result<ParseOutput>> => {
    const parser = parsers.get(mediaType);
    return parser === undefined
      ? err(aaError("INTERNAL_UNEXPECTED", "No parser for a claimed media type"))
      : parser.parse(bytes);
  },
  64 * MiB,
);

export const packPath = (stored: string) =>
  stored.startsWith(PACK_FOLDER) ? stored.slice(PACK_FOLDER.length) : stored;

export interface PackRun {
  readonly labels: EvalLabels;
  readonly input: RuleInput;
  /** The engagement, unlocked, for tests that store more (the RFI log). */
  readonly store: EngagementStore;
  /** The context `input` was loaded with: the synthetic pinned release. */
  readonly context: RuleContext;
}

/** The engagement's pinned ISM release, as `aa init` pins it. */
const ISM_VERSION = "2026.12";

export async function ingestPack(): Promise<PackRun> {
  const labels = unwrap(await readLabels(LABELS_DIR));
  const engagement = await auditedEngagement();
  unwrap(
    await engagement.store.insert(ENGAGEMENT_TABLE, {
      id: engagement.engagementId,
      name: labels.pack.organisation,
      classification: labels.pack.classification,
      ismVersion: ISM_VERSION,
      createdAt: "2026-12-15T01:02:03.456Z",
    }),
  );
  unwrap(
    await ingestEvidence({
      store: engagement.store,
      log: engagement.log,
      path: PACK_DIR,
      parse: inProcessParser,
      claimMediaType: mediaTypeForName,
    }),
  );
  const { assessmentDate, expectedDocuments, classification, scope } = labels.pack;
  unwrap(await saveSettings(engagement.store, { assessmentDate, expectedDocuments, scope }));
  const release = syntheticSnapshot(
    ISM_VERSION,
    scope.map((ismId) => ({ ismId })),
  );
  const context: RuleContext = { coverage: { release, classification } };
  const input = unwrap(await loadRuleInput(engagement.store, context));
  return { labels, input, store: engagement.store, context };
}
