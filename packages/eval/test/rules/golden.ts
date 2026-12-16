import { expect } from "bun:test";
import type { RuleFinding, RuleFindingLabel, RuleId } from "@aa/core";
import type { RuleOutput } from "@aa/rules";
import { type PackRun, packPath } from "./pack-engagement.ts";

/**
 * The golden comparison every rule's test makes: its findings on the pack are exactly the
 * labelled findings of its rule, compared by kind, subject, paths and quotes (not free-text
 * detail), with stored paths read as pack paths.
 */

const comparable = (finding: RuleFinding | RuleFindingLabel) => ({
  ruleId: finding.ruleId,
  kind: finding.kind,
  subject: packPath(finding.subject),
  paths: finding.paths.map(packPath),
  quotes: finding.quotes.map((quote) => ({ path: packPath(quote.path), quote: quote.quote })),
});

const sortedJson = (items: readonly unknown[]) => items.map((item) => JSON.stringify(item)).sort();

/** The labelled findings of `ruleId` on the pack. */
export const labelledFindings = (pack: PackRun, ruleId: RuleId) =>
  pack.labels.findings.filter((finding) => finding.ruleId === ruleId);

/** Expects `output`'s findings to be the pack's labelled findings of its rule, and some. */
export function expectLabelledFindings(pack: PackRun, output: RuleOutput): void {
  const expected = labelledFindings(pack, output.ruleId);
  expect(expected.length).toBeGreaterThan(0);
  expect(sortedJson(output.findings.map(comparable))).toEqual(sortedJson(expected.map(comparable)));
}
