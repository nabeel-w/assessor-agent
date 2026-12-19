import { type Proposed, proposeAndVerify } from "@aa/agent";
import {
  AssessmentOutcome,
  aaError,
  type EvalCitation,
  EvidenceQuality,
  type IsmId,
  type LlmCallContext,
  type LlmMessage,
  type LlmPort,
  type PackPath,
} from "@aa/core";
import type { GuardEvidence } from "@aa/guards";
import { type ControlAssessment, failedControl } from "#src/runner/run-eval.ts";

/**
 * The Propose and Verify steps of the agent loop (`proposeAndVerify` of `@aa/agent`, without its
 * tools) as the evaluation runners use them, and the result as the metrics read it. The caller
 * writes the prompt; this step never writes to the store.
 */

export interface ProposalStep {
  readonly llm: LlmPort;
  readonly evidence: GuardEvidence;
  /** The pack path of the file a cited chunk is in; undefined for an id that names no chunk. */
  readonly pathOf: (chunkId: string) => PackPath | undefined;
  readonly context?: LlmCallContext;
}

const NO_DRAFT = aaError("INTERNAL_MODEL_REPLY_INVALID", "The model gave no proposal");
const NOT_AN_OUTCOME = aaError(
  "INTERNAL_MODEL_REPLY_INVALID",
  "The proposal's outcome is not one of the IRAP outcomes",
);

/**
 * The control's result from how proposing ended, as the metrics read it: the last draft's
 * citations by pack path. A citation of a chunk with no path failed `citation-exists`, which the
 * guard rate counts, and is counted in `unresolvedCitations`, which citation precision counts as
 * wrong (#144). A draft whose outcome is outside the IRAP vocabulary gives no outcome, so
 * the control failed, as a run result has no other place for it; a quality outside the scale is
 * left out. A failed control carries why, as an error code and its fixed message.
 */
export function assessmentOf(
  ismId: IsmId,
  proposed: Proposed,
  pathOf: ProposalStep["pathOf"],
): ControlAssessment {
  const { draft, guards } = proposed;
  const outcome = AssessmentOutcome.safeParse(draft?.outcome);
  if (draft === undefined || !outcome.success) {
    const why = draft === undefined ? (proposed.error ?? NO_DRAFT) : NOT_AN_OUTCOME;
    return failedControl(ismId, why, guards);
  }
  const quality = EvidenceQuality.safeParse(draft.evidenceQuality);
  const citations: EvalCitation[] = draft.citations.flatMap(({ chunkId, quote }) => {
    const path = pathOf(chunkId);
    return path === undefined ? [] : [{ path, quote }];
  });
  const unresolved = draft.citations.length - citations.length;
  return {
    ismId,
    status: proposed.status,
    outcome: outcome.data,
    ...(quality.success && { quality: quality.data }),
    citations,
    ...(unresolved > 0 && { unresolvedCitations: unresolved }),
    guards: [...guards],
  };
}

/**
 * Proposes an outcome for `ismId` from the conversation `prompt`. A model, store or security
 * error before any draft fails the control.
 */
export async function proposeControl(
  step: ProposalStep,
  ismId: IsmId,
  prompt: readonly LlmMessage[],
): Promise<ControlAssessment> {
  const context = step.context ?? {};
  const proposed = await proposeAndVerify(
    { llm: step.llm, evidence: step.evidence, context: () => context },
    prompt,
  );
  return proposed.ok
    ? assessmentOf(ismId, proposed.value, step.pathOf)
    : failedControl(ismId, proposed.error);
}
