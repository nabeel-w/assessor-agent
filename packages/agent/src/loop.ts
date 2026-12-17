import type { AuditLog } from "@aa/audit";
import {
  AssessmentOutcome,
  type AuditEvent,
  aaError,
  type ClockPort,
  type Control,
  EvidenceQuality,
  err,
  type IsmId,
  type LlmMessage,
  type LlmPort,
  MAX_MEMORY_LINKS,
  type ModelName,
  ok,
  Proposal,
  ProposalId,
  type Result,
} from "@aa/core";
import { PROPOSE_PROMPT } from "#src/prompts.ts";
import { type Proposed, proposeAndVerify } from "#src/propose.ts";
import { sentTracker } from "#src/sent.ts";
import { type AgentSources, findingsFor, spanData } from "#src/sources.ts";
import { memoryData, toolBox } from "#src/tools.ts";

/**
 * The fixed agent loop (BUILD-SPEC, Agent loop; P5-T3, FR-20 to FR-22, FR-31): for each control,
 * gather (rule findings, evidence spans, memory), propose and verify (`proposeAndVerify`, with the
 * read-only tools), then record the `Proposal`. Every step is audited as the agent. The loop
 * holds no way to write but `record`, which takes a proposal: it never sets an outcome or makes a
 * decision, and only an assessor's action does (principle P4).
 */
export interface AgentLoop {
  readonly llm: LlmPort;
  readonly sources: AgentSources;
  /** The engagement's audit log, open; the loop appends as the agent. */
  readonly log: Pick<AuditLog, "append">;
  /** Stores one proposal (the wiring binds it to the store's proposals table). */
  readonly record: (proposal: Proposal) => Promise<Result<unknown>>;
  readonly clock: ClockPort;
  /** The chat model's name as configured, for the record. */
  readonly model: ModelName;
  /** Whether the model is offered the read-only tools; true by default. */
  readonly tools?: boolean;
}

/** Evidence spans put in the prompt per control (BUILD-SPEC, model-facing context budget). */
export const SPANS_PER_CONTROL = 8;

const NO_CONTROL = aaError("USER_NOT_FOUND", "The control is not in the engagement's ISM release");
const BAD_RECORD = aaError("INTERNAL_UNEXPECTED", "The agent made a proposal that is not valid");

/** The first two messages: the versioned prompt, then the gathered material as quoted data. */
function prompt(control: Control, material: Record<string, unknown>): LlmMessage[] {
  const { ismId, topic, statement } = control;
  return [
    { role: "system", content: PROPOSE_PROMPT.text },
    {
      role: "user",
      content: JSON.stringify({ control: { ismId, topic, statement }, ...material }),
    },
  ];
}

/** The record of what proposing gave: the model's words only where the guards allow them. */
function proposalOf(loop: AgentLoop, ismId: IsmId, proposed: Proposed, extra: object) {
  const { draft } = proposed;
  const outcome = AssessmentOutcome.safeParse(draft?.outcome);
  const quality = EvidenceQuality.safeParse(draft?.evidenceQuality);
  return Proposal.safeParse({
    id: ProposalId.generate(),
    ismId,
    status: proposed.status,
    ...(outcome.success && { outcome: outcome.data }),
    ...(quality.success && { evidenceQuality: quality.data }),
    ...(draft !== undefined && { rationale: draft.rationale }),
    citations: proposed.spans,
    guards: proposed.guards,
    model: loop.model,
    promptVersion: PROPOSE_PROMPT.version,
    createdAt: loop.clock.now().toString(),
    ...extra,
  });
}

/**
 * Runs the loop for one control and returns what it recorded. Errors when the control is not in
 * the release, on a security refusal, or when the sources, the audit log or the store fail; a
 * model that gives no usable draft is a recorded `failed` or `needs-assessor` proposal.
 */
export async function assessControl(loop: AgentLoop, ismId: IsmId): Promise<Result<Proposal>> {
  const audit = (event: AuditEvent) => loop.log.append("agent", event);
  const { sources } = loop;
  const control = sources.control(ismId);
  if (control === undefined) return err(NO_CONTROL);

  const findings = findingsFor(sources.findings, ismId);
  const hits = await sources.search(`${control.topic} ${control.statement}`, SPANS_PER_CONTROL);
  if (!hits.ok) return hits;
  const memory = await sources.memory(control);
  if (!memory.ok) return memory;
  const chunks = hits.value.map((hit) => hit.chunk);
  const gathered = await audit({
    action: "agent.gathered",
    payload: {
      ismId,
      ruleFindings: findings.length,
      spans: chunks.length,
      memoryItems: memory.value.length,
    },
  });
  if (!gathered.ok) return gathered;

  const sent = sentTracker(PROPOSE_PROMPT.version);
  sent.add(chunks, memory.value);
  const paths = new Map(sources.files.map((file) => [file.id, file.originalPath]));
  const tools =
    loop.tools === false ? undefined : toolBox({ sources, control, paths }, sent, audit);
  const proposed = await proposeAndVerify(
    {
      llm: loop.llm,
      evidence: sources.evidence,
      context: sent.context,
      ...(tools !== undefined && { tools }),
      verified: (attempt, report) =>
        audit({
          action: "agent.verified",
          payload: {
            ismId,
            attempt,
            passed: report.passed,
            failed: report.results.flatMap((r) => (r.passed ? [] : [r.guard])),
          },
        }),
    },
    prompt(control, {
      ruleFindings: findings.map(({ ruleId, kind, subject, detail }) => ({
        ruleId,
        kind,
        subject,
        detail,
      })),
      memory: memoryData(memory.value),
      evidence: chunks.map((chunk) => spanData(chunk, paths)),
    }),
  );
  if (!proposed.ok) return proposed;

  const parsed = proposalOf(loop, ismId, proposed.value, {
    tools: tools?.used() ?? [],
    memoryItemIds: sent.memoryItemIds().slice(0, MAX_MEMORY_LINKS),
  });
  if (!parsed.success) return err(BAD_RECORD);
  const proposal = parsed.data;
  const recorded = await audit({
    action: "agent.proposed",
    payload: {
      proposalId: proposal.id,
      ismId,
      status: proposal.status,
      ...(proposal.outcome !== undefined && { outcome: proposal.outcome }),
      citations: proposal.citations.length,
    },
  });
  if (!recorded.ok) return recorded;
  const stored = await loop.record(proposal);
  return stored.ok ? ok(proposal) : stored;
}

/** Runs the loop for each control in order, one model request at a time; stops at an error. */
export async function assessControls(
  loop: AgentLoop,
  ismIds: readonly IsmId[],
): Promise<Result<Proposal[]>> {
  const proposals: Proposal[] = [];
  for (const ismId of ismIds) {
    const proposal = await assessControl(loop, ismId);
    if (!proposal.ok) return proposal;
    proposals.push(proposal.value);
  }
  return ok(proposals);
}
