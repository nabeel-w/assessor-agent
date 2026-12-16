import { auditedEngagement, unwrap } from "@aa/audit/testing";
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

/** A finding as a golden test compares it with its label: pack paths, no free-text detail. */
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

export interface PackRun {
  readonly labels: EvalLabels;
  readonly input: RuleInput;
}

export async function ingestPack(): Promise<PackRun> {
  const labels = unwrap(await readLabels(LABELS_DIR));
  const engagement = await auditedEngagement();
  unwrap(
    await engagement.store.insert(ENGAGEMENT_TABLE, {
      id: engagement.engagementId,
      name: labels.pack.organisation,
      classification: labels.pack.classification,
      ismVersion: "2026.12",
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
  const input = unwrap(await loadRuleInput(engagement.store));
  return { labels, input };
}
