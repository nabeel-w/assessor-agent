import { AssessmentOutcome, type EvalLabels, type IsmId } from "@aa/core";

/**
 * The smoke subset (P4-T4): about 20 labelled controls that `bun run verify` assesses with a stub
 * model on every change, while the nightly job assesses them all.
 */
export const SMOKE_CONTROLS = 20;

/**
 * The smoke subset of the labelled controls: taken a turn at a time from each labelled outcome
 * (in the vocabulary's order, each outcome's controls in id order), so every outcome the labels
 * use is in it, then sorted by id. The same labels always give the same subset.
 */
export function smokeScope(labels: EvalLabels, size: number = SMOKE_CONTROLS): IsmId[] {
  const byOutcome = AssessmentOutcome.options.map((outcome) =>
    labels.controls
      .filter((control) => control.outcome === outcome)
      .map((control) => control.ismId)
      .sort((a, b) => a.localeCompare(b)),
  );
  const picked: IsmId[] = [];
  for (let turn = 0; picked.length < size; turn++) {
    const round = byOutcome.flatMap((ids) => ids.slice(turn, turn + 1));
    if (round.length === 0) break;
    picked.push(...round.slice(0, size - picked.length));
  }
  return picked.sort((a, b) => a.localeCompare(b));
}
