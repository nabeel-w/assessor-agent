import {
  type ControlLabel,
  type ControlRunResult,
  type EvalCitation,
  type EvalRatio,
  type LabelledQuote,
  normaliseQuote,
} from "@aa/core";
import { ratio } from "#src/metrics/stats.ts";

/**
 * A citation supports a labelled quote when it names the same file and, after whitespace is
 * normalised, one quote contains the other: a model may quote a little more or a little less
 * than the label and still point at the same evidence. An empty quote supports nothing.
 */
export function citationMatches(citation: EvalCitation, label: LabelledQuote): boolean {
  if (citation.path !== label.path) return false;
  const cited = normaliseQuote(citation.quote);
  const labelled = normaliseQuote(label.quote);
  return cited.length > 0 && (cited.includes(labelled) || labelled.includes(cited));
}

/** A scored control: its label and what the run produced for it. */
export interface ScoredControl {
  readonly label: ControlLabel;
  readonly result: ControlRunResult | undefined;
}

/** Citation precision and recall over the scored controls (PRD FR-21). */
export function citationMetrics(controls: readonly ScoredControl[]): {
  precision: EvalRatio;
  recall: EvalRatio;
} {
  let precise = 0;
  let cited = 0;
  let recalled = 0;
  let labelled = 0;
  for (const { label, result } of controls) {
    const citations = result?.citations ?? [];
    cited += citations.length;
    precise += citations.filter((c) => label.evidence.some((q) => citationMatches(c, q))).length;
    labelled += label.evidence.length;
    recalled += label.evidence.filter((q) => citations.some((c) => citationMatches(c, q))).length;
  }
  return { precision: ratio(precise, cited), recall: ratio(recalled, labelled) };
}
