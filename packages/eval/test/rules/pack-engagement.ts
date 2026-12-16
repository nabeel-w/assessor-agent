import { auditedEngagement, unwrap } from "@aa/audit/testing";
import { syntheticSnapshot } from "@aa/controls/testing";
import {
  aaError,
  type EvalLabels,
  err,
  MiB,
  type ParseOutput,
  type Result,
  type RuleFinding,
  type RuleFindingLabel,
} from "@aa/core";
import { evidenceParser, ingestEvidence } from "@aa/ingest";
import { createParsers, mediaTypeForName } from "@aa/parse";
import { loadRuleInput, type RuleInput } from "@aa/rules";
import { ENGAGEMENT_TABLE } from "@aa/store";
import { readLabels } from "#src/index.ts";
import { LABELS_DIR, PACK_DIR } from "../support/pack/fixtures.ts";

/**
 * The synthetic pack ingested into a fresh engagement, as `aa ingest` would store it, but parsed
 * in process (the parsers the sandbox runs, without a child per file) to keep the test quick.
 * Stored paths start with the pack folder's name; `packPath` takes it off for the labels.
 * The rule input carries the pack's assessment date, expected documents and scope; no ISM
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
  const { documents } = unwrap(await loadRuleInput(engagement.store));
  const { assessmentDate, expectedDocuments, classification, scope } = labels.pack;
  const release = syntheticSnapshot(
    ISM_VERSION,
    scope.map((ismId) => ({ ismId })),
  );
  const input: RuleInput = {
    documents,
    documentSet: { assessmentDate, expectedDocuments },
    coverage: { release, classification, scope },
  };
  return { labels, input };
}

/** A finding as the labels compare it: pack paths, no free-text detail. */
export const comparable = (finding: RuleFinding | RuleFindingLabel) => ({
  ruleId: finding.ruleId,
  kind: finding.kind,
  subject: packPath(finding.subject),
  paths: finding.paths.map(packPath),
  quotes: finding.quotes.map((quote) => ({ path: packPath(quote.path), quote: quote.quote })),
});

/** Items as sorted JSON, to compare two lists whatever their order. */
export const sortedJson = (items: readonly unknown[]) =>
  items.map((item) => JSON.stringify(item)).sort();

/** The labelled findings of one rule. */
export const labelledFindings = (labels: EvalLabels, ruleId: RuleFinding["ruleId"]) =>
  labels.findings.filter((finding) => finding.ruleId === ruleId);
