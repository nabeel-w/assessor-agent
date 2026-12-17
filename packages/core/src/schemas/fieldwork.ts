import { z } from "zod";
import { plaintextAtRest } from "#src/at-rest.ts";
import { RfiId } from "#src/ids.ts";
import { AssessmentOutcome, RuleId } from "#src/schemas/assessment.ts";
import { PlainDate } from "#src/schemas/eval-labels.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { Count } from "#src/schemas/records.ts";
import { FindingKind } from "#src/schemas/rules.ts";

/**
 * The fieldwork the rules keep in order (PRD FR-45 to FR-47, tasks 9 to 11): requests for
 * information, interview questions and house-style justification wording. Each is built from
 * other rules' output (gaps, missing documents, broken references) or by the agent and the
 * assessor; the rules number, group, de-duplicate and word them without a model. All of it is
 * client text: encrypted at rest, never logged.
 */

const Text = z.string().min(1).max(2000);

/** Where a request for information stands: the client answered it, or the assessor closed it. */
export const RfiStatus = z.enum(["open", "answered", "closed"]);
export type RfiStatus = z.infer<typeof RfiStatus>;

/**
 * A request for information to the assessed organisation (BUILD-SPEC Appendix A). The store keeps
 * only its id in clear; every other field is encrypted.
 */
export const Rfi = z
  .strictObject({
    id: plaintextAtRest(RfiId),
    /** The controls an answer would resolve. */
    ismIds: z.array(IsmId),
    question: Text,
    status: RfiStatus,
    answer: Text.optional(),
    raisedAt: PlainDate,
    /** When the client agreed to answer by; an open request past it is overdue. */
    due: PlainDate.optional(),
    closedAt: PlainDate.optional(),
  })
  .refine((rfi) => (rfi.status === "closed") === (rfi.closedAt !== undefined), {
    message: "a closed request has a closing date, and only a closed one",
  });
export type Rfi = z.infer<typeof Rfi>;

/** What the RFI log reads: every request raised, and the day its chase list is drawn up. */
export const RfiLogInput = z.strictObject({
  rfis: z.array(Rfi),
  asOf: PlainDate,
});
export type RfiLogInput = z.infer<typeof RfiLogInput>;

/** One request as the RFI log lists it (FR-45): its number, in the order requests were raised. */
export const RfiLogRow = z.strictObject({
  number: z.string().regex(/^RFI-\d{3,}$/),
  status: RfiStatus,
  question: Text,
  ismIds: z.array(IsmId),
  raisedAt: PlainDate,
  due: PlainDate.optional(),
  closedAt: PlainDate.optional(),
  /** Days from raising to closing, or to the log's date while it is still open. */
  daysOpen: Count,
  answer: Text.optional(),
});
export type RfiLogRow = z.infer<typeof RfiLogRow>;

/**
 * A request drafted from a gap a rule found (FR-25): a missing or out-of-date document, a control
 * the annex leaves out, a reference that does not hold. `rank` 1 is asked first: the request that
 * would resolve the most controls. The assessor raises it into the RFI log (`aa rfi add`).
 */
export const GapRequestRow = z.strictObject({
  rank: Count.positive(),
  ruleId: RuleId,
  kind: FindingKind,
  subject: z.string().min(1).max(200),
  question: Text,
  ismIds: z.array(IsmId),
});
export type GapRequestRow = z.infer<typeof GapRequestRow>;

/** One question for an interview: who to ask, which controls it serves, what they should bring. */
export const InterviewQuestion = z.strictObject({
  /** The person's role as the assessor names it: "System owner", "Service desk". */
  role: z.string().min(1).max(100),
  question: Text,
  ismIds: z.array(IsmId),
  bring: z.array(z.string().min(1).max(200)),
});
export type InterviewQuestion = z.infer<typeof InterviewQuestion>;

/** One question of a role's interview pack (FR-46), the same question across controls merged. */
export const InterviewPackRow = z.strictObject({
  role: z.string().min(1).max(100),
  /** The role's pack number, then the question's: "2.3". */
  number: z.string().regex(/^\d+\.\d+$/),
  question: Text,
  ismIds: z.array(IsmId),
  bring: z.array(z.string().min(1).max(200)),
  /** How many questions were merged into this one. */
  merged: Count,
});
export type InterviewPackRow = z.infer<typeof InterviewPackRow>;

/** The outcomes whose justification follows the firm's house style (PRD task 11). */
export const JustifiedOutcome = AssessmentOutcome.extract([
  "Not applicable",
  "Not implemented",
  "Alternate control",
  "Not assessed",
]);
export type JustifiedOutcome = z.infer<typeof JustifiedOutcome>;

/** A template's placeholder name, written `{reason}` in the template's text. */
export const PlaceholderName = z.string().regex(/^[a-z][A-Za-z0-9]*$/);

/**
 * The firm's house style (FR-47): one template per outcome, in the firm's words, with
 * placeholders such as `{control}` and `{reason}`. The firm edits it; an outcome it leaves out
 * keeps the default wording.
 */
export const HouseStyle = z.strictObject({
  templates: z.partialRecord(JustifiedOutcome, Text),
});
export type HouseStyle = z.infer<typeof HouseStyle>;

/** A control that needs its justification worded, with the values for its template. */
export const JustificationRequest = z.strictObject({
  ismId: IsmId,
  outcome: JustifiedOutcome,
  values: z.record(PlaceholderName, z.string().min(1).max(1000)),
});
export type JustificationRequest = z.infer<typeof JustificationRequest>;

/** What the justification wording rule reads: the firm's house style, if any, and the requests. */
export const JustificationInput = z.strictObject({
  houseStyle: HouseStyle.optional(),
  requests: z.array(JustificationRequest),
});
export type JustificationInput = z.infer<typeof JustificationInput>;

/** Whose template worded a justification: the firm's, or the default for its outcome. */
export const TemplateSource = z.enum(["firm", "default"]);
export type TemplateSource = z.infer<typeof TemplateSource>;

/** One control's justification, worded in the house style (FR-47). */
export const JustificationRow = z.strictObject({
  ismId: IsmId,
  outcome: JustifiedOutcome,
  wording: z.string().min(1),
  template: TemplateSource,
  /** Placeholders the request gave no value for; the wording shows them as `[name]`. */
  missing: z.array(PlaceholderName),
});
export type JustificationRow = z.infer<typeof JustificationRow>;
