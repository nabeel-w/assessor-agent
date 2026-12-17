import { z } from "zod";
import { plaintextAtRest } from "#src/at-rest.ts";
import { DecisionId, ProposalId } from "#src/ids.ts";
import { AssessmentOutcome, DecisionAction } from "#src/schemas/assessment.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { MemoryText } from "#src/schemas/memory.ts";
import { IsoInstant, oneLineText } from "#src/schemas/records.ts";

/**
 * An assessor's decision on one control (BUILD-SPEC Appendix A `Decision`; P5-T5, FR-30, FR-31,
 * principle P4): the only record that sets a control's outcome. The model never makes one; the
 * review screen does, for each accept, edit or reject. Decisions are only added: the newest per
 * control counts, and a later proposal never overwrites one.
 */

/** Who decided, as the assessor's name is configured: their words, so sealed at rest. */
export const AssessorName = oneLineText(200);
export type AssessorName = z.infer<typeof AssessorName>;

/**
 * One decision. `proposalId` names the agent's proposal it acts on; an accept or a reject always
 * has one, an edit may be the assessor's own outcome for a control with no proposal. `rationale`
 * is why, in the assessor's words; a reject must say why. Every field but the id is sealed.
 */
export const Decision = z
  .strictObject({
    id: plaintextAtRest(DecisionId),
    proposalId: ProposalId.optional(),
    ismId: IsmId,
    action: DecisionAction,
    outcome: AssessmentOutcome,
    rationale: MemoryText.optional(),
    assessor: AssessorName,
    at: IsoInstant,
  })
  .refine((d) => d.action !== "reject" || d.rationale !== undefined, "a reject must say why")
  .refine(
    (d) => d.action === "edit" || d.proposalId !== undefined,
    "an accept or a reject acts on a proposal",
  );
export type Decision = z.infer<typeof Decision>;

/**
 * A control's outcome as an assessor decided it (principle P4). The brand makes it constructible
 * only through `decidedOutcome`, from a `Decision`: exports read these, never a proposal's outcome.
 */
export type DecidedOutcome = {
  readonly ismId: IsmId;
  readonly outcome: AssessmentOutcome;
  readonly decisionId: DecisionId;
} & z.$brand<"DecidedOutcome">;

/** The outcome a decision sets. */
export const decidedOutcome = (decision: Decision): DecidedOutcome =>
  ({
    ismId: decision.ismId,
    outcome: decision.outcome,
    decisionId: decision.id,
  }) as DecidedOutcome;

/**
 * Each control's newest record by id order (ids are UUIDv7, so creation order), sorted by ISM id:
 * for records that are only added, where the newest per control counts (scope marks, decisions).
 */
export function newestPerControl<T extends { readonly id: string; readonly ismId: IsmId }>(
  records: readonly T[],
): T[] {
  const newest = new Map<IsmId, T>();
  for (const record of [...records].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    newest.set(record.ismId, record);
  }
  return [...newest.values()].sort((a, b) => (a.ismId < b.ismId ? -1 : 1));
}

/** Each control's current decision, sorted by ISM id (FR-31: the newest decision counts). */
export const currentDecisions = (decisions: readonly Decision[]): Decision[] =>
  newestPerControl(decisions);

/** Each decided control's outcome, from its current decision, sorted by ISM id. */
export const decidedOutcomes = (decisions: readonly Decision[]): DecidedOutcome[] =>
  currentDecisions(decisions).map(decidedOutcome);
