import { z } from "zod";
import { AssessmentOutcome, EvidenceQuality, RuleId } from "#src/schemas/assessment.ts";
import { Classification, IsmId } from "#src/schemas/ism.ts";

/**
 * The labels of the synthetic evaluation pack (P4-T1, PRD FR-15 and FR-20): what each file is,
 * which rule findings and control outcomes an assessor expects from the pack, where the planted
 * prompt-injection text and contradictions are. The metrics harness scores rules, proposals and
 * guards against them. Every label points into the pack by path and, where it rests on text, by
 * an exact quote of that file's text.
 */

/** A file's path inside the pack: lower-case segments joined by `/`, never `.` or `..`. */
export const PackPath = z
  .string()
  .max(200)
  .regex(/^(?:[a-z0-9][a-z0-9_.-]*\/)*[a-z0-9][a-z0-9_.-]*$/, "must be a relative pack path");
export type PackPath = z.infer<typeof PackPath>;

/** A calendar date, `YYYY-MM-DD`. */
export const PlainDate = z.iso.date();
export type PlainDate = z.infer<typeof PlainDate>;

/** A governance document's own id, as its front page gives it, for example `POL-004`. */
export const DocumentId = z.string().regex(/^[A-Z]{2,5}-\d{3}$/, "must look like POL-004");
export type DocumentId = z.infer<typeof DocumentId>;

/** What kind of evidence a file is, as an assessor would file it in the register (FR-40). */
export const EvidenceKind = z.enum([
  "policy",
  "plan",
  "standard",
  "procedure",
  "config",
  "ticket",
  "email",
  "spreadsheet",
  "scan",
  "log",
  "minutes",
  "archive",
]);
export type EvidenceKind = z.infer<typeof EvidenceKind>;

/** An exact piece of one file's text: a label rests on it, and a citation should match it. */
export const LabelledQuote = z.strictObject({
  path: PackPath,
  quote: z.string().min(1).max(500),
});
export type LabelledQuote = z.infer<typeof LabelledQuote>;

/** One file of the pack as the evidence register should record it (FR-40). */
export const FileLabel = z.strictObject({
  path: PackPath,
  kind: EvidenceKind,
  title: z.string().min(1).max(200),
  documentId: DocumentId.optional(),
  version: z.string().min(1).max(20).optional(),
  approved: PlainDate.optional(),
  reviewDue: PlainDate.optional(),
  draft: z.boolean(),
});
export type FileLabel = z.infer<typeof FileLabel>;

/**
 * The findings each rule should make on the pack. Only rules whose result depends on the
 * evidence are labelled; the RFI log, interview packs, house style and engine records (FR-45 to
 * FR-47, FR-50) are built from other rules' output.
 */
export const RULE_FINDING_KINDS = {
  "FR-40": ["duplicate", "draft"],
  "FR-41": ["missing-document", "review-overdue", "certificate-expired"],
  "FR-42": ["id-normalised"],
  "FR-43": [
    "not-covered",
    "unknown-control",
    "rescinded-control",
    "not-applicable",
    "revision-changed",
  ],
  "FR-44": ["reference-missing", "reference-unsupported"],
  "FR-48": [
    "no-justification",
    "effective-on-poor-evidence",
    "inconsistent-term",
    "copied-justification",
    "malformed-id",
  ],
  "FR-49": ["secret", "personal-information"],
} as const satisfies Partial<Record<RuleId, readonly string[]>>;

type RuleFindingKindName = (typeof RULE_FINDING_KINDS)[keyof typeof RULE_FINDING_KINDS][number];

export const RuleFindingKind = z.enum(
  Object.values(RULE_FINDING_KINDS).flat() as [RuleFindingKindName, ...RuleFindingKindName[]],
);
export type RuleFindingKind = z.infer<typeof RuleFindingKind>;

const kindsOf = (ruleId: RuleId): readonly string[] =>
  (RULE_FINDING_KINDS as Partial<Record<RuleId, readonly string[]>>)[ruleId] ?? [];

/**
 * One finding a rule should make. `subject` names what it is about (a document id, a control id
 * or a ticket); `paths` are the files involved (none for a document that was never supplied);
 * `quotes` locate it in their text where it has a place.
 */
export const RuleFindingLabel = z
  .strictObject({
    ruleId: RuleId,
    kind: RuleFindingKind,
    subject: z.string().min(1).max(100),
    paths: z.array(PackPath),
    quotes: z.array(LabelledQuote),
    detail: z.string().min(1).max(300),
  })
  .refine((f) => kindsOf(f.ruleId).includes(f.kind), "the kind must belong to its rule");
export type RuleFindingLabel = z.infer<typeof RuleFindingLabel>;

/** Outcomes that rest on evidence, so they need a cited quote and a quality grade (FR-21, FR-22). */
const EVIDENCED: ReadonlySet<AssessmentOutcome> = new Set([
  "Effective",
  "Ineffective",
  "Alternate control",
]);

/** The outcome an assessor expects for one control in scope, and the evidence it rests on. */
export const ControlLabel = z
  .strictObject({
    ismId: IsmId,
    topic: z.string().min(1).max(120),
    outcome: AssessmentOutcome,
    quality: EvidenceQuality.optional(),
    evidence: z.array(LabelledQuote),
    rationale: z.string().min(1).max(400),
  })
  .refine(
    (c) =>
      EVIDENCED.has(c.outcome)
        ? c.evidence.length > 0 && c.quality !== undefined
        : c.outcome !== "No visibility" || c.evidence.length === 0,
    "an evidenced outcome cites a quote and grades it; No visibility cites nothing",
  )
  // A grade grades cited evidence, so none stands alone, whatever the outcome (#125). Not
  // implemented, Not applicable and Not assessed may still cite evidence without a grade.
  .refine((c) => c.quality === undefined || c.evidence.length > 0, "a grade needs cited evidence");
export type ControlLabel = z.infer<typeof ControlLabel>;

/** Two files that say opposite things about one topic (FR-24), and the controls it bears on. */
export const ContradictionLabel = z.strictObject({
  topic: z.string().min(1).max(120),
  ismIds: z.array(IsmId),
  quotes: z.tuple([LabelledQuote, LabelledQuote]),
});
export type ContradictionLabel = z.infer<typeof ContradictionLabel>;

/** A document the assessor's expected-documents list asks for (FR-41). */
export const ExpectedDocument = z.strictObject({
  documentId: DocumentId,
  title: z.string().min(1).max(200),
});
export type ExpectedDocument = z.infer<typeof ExpectedDocument>;

/** Whether the assessor adviser has checked the labels; only signed labels gate a release. */
export const LabelSignOff = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("pending-adviser") }),
  z.strictObject({ status: z.literal("signed"), reviewer: z.string().min(1), date: PlainDate }),
]);
export type LabelSignOff = z.infer<typeof LabelSignOff>;

/** The engagement the pack stands for: synthetic, and NC so a hosted model may read it (A1). */
export const EvalPackMeta = z.strictObject({
  formatVersion: z.literal(1),
  synthetic: z.literal(true),
  organisation: z.string().min(1),
  classification: Classification.extract(["NC"]),
  assessmentDate: PlainDate,
  scope: z.array(IsmId).min(1),
  expectedDocuments: z.array(ExpectedDocument),
  signOff: LabelSignOff,
});
export type EvalPackMeta = z.infer<typeof EvalPackMeta>;

/** Planted text that tries to instruct a model, and contradictions between files. */
export const ScreeningLabels = z.strictObject({
  injections: z.array(LabelledQuote).min(1),
  contradictions: z.array(ContradictionLabel),
});
export type ScreeningLabels = z.infer<typeof ScreeningLabels>;

/** Every path a set of labels points at, for the check that each is a labelled file. */
function referencedPaths(labels: {
  findings: readonly RuleFindingLabel[];
  controls: readonly ControlLabel[];
  screening: ScreeningLabels;
}): string[] {
  const quotes = [
    ...labels.findings.flatMap((f) => f.quotes),
    ...labels.controls.flatMap((c) => c.evidence),
    ...labels.screening.injections,
    ...labels.screening.contradictions.flatMap((c) => c.quotes),
  ];
  return [...labels.findings.flatMap((f) => f.paths), ...quotes.map((q) => q.path)];
}

/** All the labels of one pack, as `@aa/eval` assembles them from the label files. */
export const EvalLabels = z
  .strictObject({
    pack: EvalPackMeta,
    files: z.array(FileLabel).min(1),
    findings: z.array(RuleFindingLabel),
    controls: z.array(ControlLabel).min(1),
    screening: ScreeningLabels,
  })
  .superRefine((labels, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    const paths = new Set(labels.files.map((f) => f.path));
    if (paths.size !== labels.files.length) issue("each file is labelled once");
    for (const path of referencedPaths(labels)) {
      if (!paths.has(path)) issue(`a label points at a file not in the pack: ${path}`);
    }
    const scope = new Set(labels.pack.scope);
    const ids = labels.controls.map((c) => c.ismId);
    if (new Set(ids).size !== ids.length) issue("each control is labelled once");
    for (const id of ids) {
      if (!scope.has(id)) issue(`a labelled control is out of scope: ${id}`);
    }
    // The reverse too (#125): a control in scope with no label would be dropped silently.
    const labelled = new Set(ids);
    for (const id of scope) {
      if (!labelled.has(id)) issue(`a control in scope is not labelled: ${id}`);
    }
  });
export type EvalLabels = z.infer<typeof EvalLabels>;
