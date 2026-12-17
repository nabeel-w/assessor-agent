import { type Proposed, proposeAndVerify } from "@aa/agent";
import {
  AssessmentOutcome,
  type EvalCitation,
  EvidenceQuality,
  type IsmId,
  type LlmCallContext,
  type LlmMessage,
  type LlmPort,
  type PackPath,
} from "@aa/core";
import type { GuardEvidence } from "@aa/guards";
import type { ControlAssessment } from "#src/runner/run-eval.ts";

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

/**
 * The control's result from how proposing ended, as the metrics read it: the last draft's
 * citations by pack path (a citation of a chunk with no path failed `citation-exists`, which the
 * guard rate counts). A draft whose outcome is outside the IRAP vocabulary gives no outcome, so
 * the control failed, as a run result has no other place for it; a quality outside the scale is
 * left out.
 */
export function assessmentOf(
  ismId: IsmId,
  proposed: Proposed,
  pathOf: ProposalStep["pathOf"],
): ControlAssessment {
  const { draft, guards } = proposed;
  const outcome = AssessmentOutcome.safeParse(draft?.outcome);
  if (draft === undefined || !outcome.success) {
    return { ismId, status: "failed", citations: [], guards: [...guards] };
  }
  const quality = EvidenceQuality.safeParse(draft.evidenceQuality);
  const citations: EvalCitation[] = draft.citations.flatMap(({ chunkId, quote }) => {
    const path = pathOf(chunkId);
    return path === undefined ? [] : [{ path, quote }];
  });
  return {
    ismId,
    status: proposed.status,
    outcome: outcome.data,
    ...(quality.success && { quality: quality.data }),
    citations,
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
    : { ismId, status: "failed", citations: [], guards: [] };
}
