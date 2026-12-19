import { byCodeUnit, type EvalFinding, type FindingMetrics, RuleId } from "@aa/core";
import { ratio } from "#src/metrics/stats.ts";

const keyOf = (f: EvalFinding) => `${f.ruleId}\u0000${f.kind}\u0000${f.subject}`;

const compareFindings = (a: EvalFinding, b: EvalFinding) => byCodeUnit(keyOf(a), keyOf(b));

/** One finding per key, in a fixed order, so a rule reporting a finding twice counts once. */
function distinct(findings: readonly EvalFinding[]): EvalFinding[] {
  const byKey = new Map(
    findings.map((f) => [keyOf(f), { ruleId: f.ruleId, kind: f.kind, subject: f.subject }]),
  );
  return [...byKey.values()].sort(compareFindings);
}

/**
 * Rule findings against the labelled ones, matched on rule, kind and subject. Recall is the
 * share of seeded gaps the rules found (gap recall); precision the share of their findings that
 * the labels expect.
 */
export function findingMetrics(
  labelled: readonly EvalFinding[],
  produced: readonly EvalFinding[],
): FindingMetrics {
  const expected = distinct(labelled);
  const found = distinct(produced);
  const expectedKeys = new Set(expected.map(keyOf));
  const foundKeys = new Set(found.map(keyOf));
  const measure = (ruleId?: RuleId) => {
    const ofRule = (f: EvalFinding) => ruleId === undefined || f.ruleId === ruleId;
    const wanted = expected.filter(ofRule);
    const hit = wanted.filter((f) => foundKeys.has(keyOf(f))).length;
    return {
      recall: ratio(hit, wanted.length),
      precision: ratio(hit, found.filter(ofRule).length),
    };
  };
  const rules = RuleId.options.filter((id) => [...expected, ...found].some((f) => f.ruleId === id));
  return {
    ...measure(),
    byRule: rules.map((ruleId) => ({ ruleId, ...measure(ruleId) })),
    missed: expected.filter((f) => !foundKeys.has(keyOf(f))),
    unexpected: found.filter((f) => !expectedKeys.has(keyOf(f))),
  };
}
