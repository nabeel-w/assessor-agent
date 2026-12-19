import { z } from "zod";
import { ChunkId } from "#src/ids.ts";
import type { AssessmentOutcome, EvidenceQuality } from "#src/schemas/assessment.ts";
import type { EvidenceKind } from "#src/schemas/eval-labels.ts";
import { Count } from "#src/schemas/records.ts";
import { TextSpan } from "#src/schemas/search.ts";

/**
 * A proposal as the model writes it and the guards check it (BUILD-SPEC, Agent loop, Verify;
 * P5-T2; PRD FR-15, FR-21 to FR-23, SR-15). The guards are deterministic and run without a model:
 * they never change a proposal, they only say whether it may be recorded.
 */

/** The guards that check a proposal before it is recorded, in the order they report. */
export const GuardName = z.enum([
  "citation-exists",
  "quote-match",
  "vocabulary",
  "evidence-quality",
  "unsupported-effective",
  "injection",
]);
export type GuardName = z.infer<typeof GuardName>;

/** The most citations one proposal may carry. */
export const MAX_CITATIONS = 20;

/** The longest quote one citation may carry. */
export const MAX_QUOTE_CHARS = 4000;

/**
 * The shortest quote, after whitespace normalisation, that can support a proposal: a word or two
 * is found in almost any text, so it proves nothing about the evidence (FR-21).
 */
export const MIN_QUOTE_CHARS = 10;

/**
 * A citation as the model writes it: the id of a chunk it was shown (its span id) and a verbatim
 * quote of that chunk's text. The id is plain text here so that a made-up id fails the
 * `citation-exists` guard, with a message the model can act on, rather than the reply's parse.
 */
export const CitationClaim = z.strictObject({
  chunkId: z.string().min(1).max(100),
  quote: z.string().min(1).max(MAX_QUOTE_CHARS),
});
export type CitationClaim = z.infer<typeof CitationClaim>;

/**
 * What the model proposes for one control. Outcome and evidence quality are text, not the closed
 * vocabularies, so a word outside them reaches the `vocabulary` and `evidence-quality` guards.
 */
export const ProposalDraft = z.strictObject({
  outcome: z.string().min(1).max(100),
  evidenceQuality: z.string().min(1).max(100),
  rationale: z.string().min(1).max(8000),
  citations: z.array(CitationClaim).max(MAX_CITATIONS),
});
export type ProposalDraft = z.infer<typeof ProposalDraft>;

/**
 * A cited span the guards verified (BUILD-SPEC Appendix A `Span`): `quote` is the chunk's own text
 * at `start` to `end` (UTF-16 offsets into `Chunk.text`, end exclusive).
 */
export const Span = z
  .strictObject({ chunkId: ChunkId, start: Count, end: Count, quote: z.string().min(1) })
  .refine((span) => span.end > span.start, "a span must not be empty");
export type Span = z.infer<typeof Span>;

/**
 * One guard's verdict on a proposal. A failed guard says why in `message`, written for the model's
 * one retry: it names citations by their position, never by evidence text, so it can be logged.
 */
export const GuardResult = z.strictObject({
  guard: GuardName,
  passed: z.boolean(),
  message: z.string().min(1).max(1000).optional(),
});
export type GuardResult = z.infer<typeof GuardResult>;

/** What made the injection screen flag a piece of text (FR-15). */
export const InjectionCue = z.enum([
  "addresses-ai",
  "overrides-instructions",
  "role-marker",
  "steers-outcome",
  "exfiltration",
  "continues-flagged-text",
]);
export type InjectionCue = z.infer<typeof InjectionCue>;

/** A piece of evidence text that reads as instructions to an AI system: data, never obeyed. */
export const InjectionFlag = z.strictObject({ cue: InjectionCue, span: TextSpan });
export type InjectionFlag = z.infer<typeof InjectionFlag>;

/** The only outcomes a proposal may give with no supporting evidence (FR-22). */
export const OUTCOMES_WITHOUT_EVIDENCE: readonly AssessmentOutcome[] = [
  "No visibility",
  "Not implemented",
];

/**
 * The best evidence quality each kind of evidence can support (FR-23): a policy statement, or a
 * plan, standard or procedure that only states intent, is no better than Poor; a scan or
 * screenshot no better than Fair. Kinds not listed are not capped. Only the assessor overrides.
 */
export const EVIDENCE_QUALITY_CAPS: Readonly<Partial<Record<EvidenceKind, EvidenceQuality>>> = {
  policy: "Poor",
  plan: "Poor",
  standard: "Poor",
  procedure: "Poor",
  scan: "Fair",
};
