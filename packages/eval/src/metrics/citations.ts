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

/** A control's citations with a repeat (same file, same normalised quote) counted once. */
function distinctCitations(citations: readonly EvalCitation[]): EvalCitation[] {
  const byKey = new Map(citations.map((c) => [`${c.path}\u0000${normaliseQuote(c.quote)}`, c]));
  return [...byKey.values()];
}

/**
 * Citation precision and recall over the scored controls (PRD FR-21). A citation repeated in one
 * control counts once, as findings are de-duplicated (#130); a citation of a span id that names no
 * chunk, made up by the model, counts as cited and wrong (#144).
 */
export function citationMetrics(controls: readonly ScoredControl[]): {
  precision: EvalRatio;
  recall: EvalRatio;
  unresolved: number;
} {
  let precise = 0;
  let cited = 0;
  let recalled = 0;
  let labelled = 0;
  let unresolved = 0;
  for (const { label, result } of controls) {
    const citations = distinctCitations(result?.citations ?? []);
    const madeUp = result?.unresolvedCitations ?? 0;
    unresolved += madeUp;
    cited += citations.length + madeUp;
    precise += citations.filter((c) => label.evidence.some((q) => citationMatches(c, q))).length;
    labelled += label.evidence.length;
    recalled += label.evidence.filter((q) => citations.some((c) => citationMatches(c, q))).length;
  }
  return { precision: ratio(precise, cited), recall: ratio(recalled, labelled), unresolved };
}
