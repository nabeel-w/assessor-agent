import {
  AssessmentOutcome,
  type EvalCitation,
  EvidenceQuality,
  type GuardCheck,
  type IsmId,
  type LlmCallContext,
  type LlmMessage,
  type LlmPort,
  type PackPath,
  ProposalDraft,
} from "@aa/core";
import { type GuardEvidence, type GuardReport, guardFeedback, runGuards } from "@aa/guards";
import type { ControlAssessment } from "#src/runner/run-eval.ts";

/**
 * The Propose and Verify steps of the agent loop (BUILD-SPEC, Agent loop) as the evaluation runner
 * needs them, until the agent loop (P5) lands and a runner calls it instead: one structured call
 * for a `ProposalDraft`, the guards, one retry with the guards' messages, and the outcome as the
 * metrics read it. The caller writes the prompt; this step never writes to the store.
 */

export interface ProposalStep {
  readonly llm: LlmPort;
  readonly evidence: GuardEvidence;
  /** The pack path of the file a cited chunk is in; undefined for an id that names no chunk. */
  readonly pathOf: (chunkId: string) => PackPath | undefined;
  readonly context?: LlmCallContext;
}

/** The two tries the loop gives a proposal: the first, and one retry after a guard fails. */
const ATTEMPTS = [1, 2] as const;

/**
 * The citations as the metrics read them, by pack path. A citation of a chunk that does not exist
 * has no path to name; the proposal failed `citation-exists` for it, which the guard rate counts.
 */
function packCitations(draft: ProposalDraft, step: ProposalStep): EvalCitation[] {
  return draft.citations.flatMap(({ chunkId, quote }) => {
    const path = step.pathOf(chunkId);
    return path === undefined ? [] : [{ path, quote }];
  });
}

/**
 * The control's result from its last draft. A draft whose outcome is outside the IRAP vocabulary
 * gives no outcome, so the control failed; an evidence quality outside the scale is left out.
 */
function assessment(
  ismId: IsmId,
  draft: ProposalDraft,
  passed: boolean,
  guards: GuardCheck[],
  step: ProposalStep,
): ControlAssessment {
  const outcome = AssessmentOutcome.safeParse(draft.outcome);
  if (!outcome.success) return { ismId, status: "failed", citations: [], guards };
  const quality = EvidenceQuality.safeParse(draft.evidenceQuality);
  return {
    ismId,
    status: passed ? "proposed" : "needs-assessor",
    outcome: outcome.data,
    ...(quality.success ? { quality: quality.data } : {}),
    citations: packCitations(draft, step),
    guards,
  };
}

const checksOf = (report: GuardReport, attempt: number): GuardCheck[] =>
  report.results.map(({ guard, passed }) => ({ guard, attempt, passed }));

/**
 * Proposes an outcome for `ismId` from the conversation `prompt`. A model or store error ends the
 * control: failed if no draft was checked yet, else left for the assessor with the last draft.
 */
export async function proposeControl(
  step: ProposalStep,
  ismId: IsmId,
  prompt: readonly LlmMessage[],
): Promise<ControlAssessment> {
  const guards: GuardCheck[] = [];
  let messages = [...prompt];
  let last: ProposalDraft | undefined;
  for (const attempt of ATTEMPTS) {
    const reply = await step.llm.chat({
      messages,
      schema: ProposalDraft,
      ...(step.context === undefined ? {} : { context: step.context }),
    });
    if (!reply.ok) break;
    const report = await runGuards(reply.value.output, step.evidence);
    if (!report.ok) break;
    last = reply.value.output;
    guards.push(...checksOf(report.value, attempt));
    if (report.value.passed) return assessment(ismId, last, true, guards, step);
    messages = [
      ...messages,
      { role: "assistant", content: reply.value.content },
      { role: "user", content: guardFeedback(report.value) },
    ];
  }
  return last === undefined
    ? { ismId, status: "failed", citations: [], guards }
    : assessment(ismId, last, false, guards, step);
}
