import {
  AssessmentOutcome,
  type ChunkId,
  type ControlLabel,
  type ControlRunResult,
  type EvalCitation,
  type EvidenceFileId,
  EvidenceQuality,
  type GuardCheck,
  type LlmMessage,
  type LlmPort,
  ok,
  type ProposalDraft,
  ProposalDraft as ProposalDraftSchema,
  type Result,
} from "@aa/core";
import { type GuardEvidence, type GuardReport, guardFeedback, runGuards } from "@aa/guards";
import type { KeywordHit } from "@aa/search";
import { PROPOSE_PROMPT_VERSION, PROPOSE_SYSTEM_PROMPT } from "#src/matrix/prompt.ts";

/** What assessing one control needs: the chat model, the guards' evidence and the pack paths. */
export interface ProposeContext {
  readonly chat: LlmPort;
  readonly evidence: GuardEvidence;
  /** Each evidence file's path in the pack. */
  readonly paths: ReadonlyMap<EvidenceFileId, string>;
}

/** The longest reply asked for: a proposal with a few citations. */
const MAX_REPLY_TOKENS = 2048;

/** The control and its evidence spans, as quoted data in one user message. */
function question(
  control: ControlLabel,
  hits: readonly KeywordHit[],
  paths: ProposeContext["paths"],
) {
  return JSON.stringify({
    control: { ismId: control.ismId, requirement: control.topic },
    evidence: hits.map(({ chunk }) => ({
      spanId: chunk.id,
      file: paths.get(chunk.fileId) ?? "unknown",
      text: chunk.text,
    })),
  });
}

/** The guards' verdicts on one attempt, as the run records them. */
const checksOf = (report: GuardReport, attempt: 1 | 2): GuardCheck[] =>
  report.results.map(({ guard, passed }) => ({ guard, attempt, passed }));

/** The draft's citations of spans it was shown, by pack path; made-up span ids have no path. */
function citationsOf(
  draft: ProposalDraft,
  hits: readonly KeywordHit[],
  paths: ProposeContext["paths"],
): EvalCitation[] {
  const shown = new Map<string, EvidenceFileId>(hits.map(({ chunk }) => [chunk.id, chunk.fileId]));
  return draft.citations.flatMap(({ chunkId, quote }) => {
    const fileId = shown.get(chunkId);
    const path = fileId === undefined ? undefined : paths.get(fileId);
    return path === undefined ? [] : [{ path, quote }];
  });
}

/** Peak resident memory of this process so far (`maxRSS` is in KiB). */
const peakRss = () => process.resourceUsage().maxRSS * 1024;

/**
 * Asks the model for a proposal on `control` from `hits` (BUILD-SPEC Agent loop: propose,
 * verify, one retry with the guards' message) and records how it ended. A model error marks the
 * control failed; a security refusal stops the run. An outcome outside the IRAP vocabulary after
 * the retry is recorded as failed, as a run result has no other place for it.
 */
export async function proposeControl(
  context: ProposeContext,
  control: ControlLabel,
  hits: readonly KeywordHit[],
): Promise<Result<ControlRunResult>> {
  const started = performance.now();
  const chunkIds: ChunkId[] = hits.map(({ chunk }) => chunk.id);
  let messages: LlmMessage[] = [
    { role: "system", content: PROPOSE_SYSTEM_PROMPT },
    { role: "user", content: question(control, hits, context.paths) },
  ];
  const guards: GuardCheck[] = [];
  let draft: ProposalDraft | null = null;
  let passed = false;
  for (const attempt of [1, 2] as const) {
    const reply = await context.chat.chat({
      messages,
      schema: ProposalDraftSchema,
      maxTokens: MAX_REPLY_TOKENS,
      context: { promptVersion: PROPOSE_PROMPT_VERSION, chunkIds },
    });
    if (!reply.ok) {
      if (reply.error.code.startsWith("SECURITY_")) return reply;
      draft = null;
      break;
    }
    draft = reply.value.output;
    const report = await runGuards(draft, context.evidence);
    if (!report.ok) return report;
    guards.push(...checksOf(report.value, attempt));
    passed = report.value.passed;
    if (passed) break;
    messages = [
      ...messages,
      { role: "assistant", content: JSON.stringify(draft) },
      {
        role: "user",
        content: `The proposal failed these checks:\n${guardFeedback(report.value)}\nReply again with a corrected proposal.`,
      },
    ];
  }
  const outcome = AssessmentOutcome.safeParse(draft?.outcome).data;
  const quality = EvidenceQuality.safeParse(draft?.evidenceQuality).data;
  const base = {
    ismId: control.ismId,
    guards,
    durationMs: Math.round(performance.now() - started),
    peakRssBytes: peakRss(),
  };
  if (draft === null || outcome === undefined) {
    return ok({ ...base, status: "failed", citations: [] });
  }
  return ok({
    ...base,
    status: passed ? "proposed" : "needs-assessor",
    outcome,
    ...(quality !== undefined && { quality }),
    citations: citationsOf(draft, hits, context.paths),
  });
}
