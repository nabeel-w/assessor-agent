import { z } from "zod";
import { ControlDetailsField } from "#src/schemas/control-details.ts";
import { DocumentId, EvidenceKind, RULE_FINDING_KINDS } from "#src/schemas/eval-labels.ts";
import { Classification, IsmId } from "#src/schemas/ism.ts";
import { PlainDate, Sha256Hex } from "#src/schemas/records.ts";

/**
 * What the report's export rests on (PRD FR-49): the documents-reviewed appendix (task 13) and
 * the redaction check (task 14) that finds secrets and personal information in text before it
 * is exported.
 */

/**
 * One evidence file as the report's documents-reviewed appendix lists it: its title, kind (#173),
 * id, version and approval date where its front page or file type states them, its marking and
 * its SHA-256.
 * `readable` is false for a file whose text aa has not read (failed, or waiting for OCR).
 */
export const DocumentsReviewedRow = z.strictObject({
  path: z.string().min(1),
  title: z.string().min(1).optional(),
  kind: EvidenceKind.optional(),
  documentId: DocumentId.optional(),
  version: z.string().min(1).optional(),
  approved: PlainDate.optional(),
  label: Classification,
  sha256: Sha256Hex,
  readable: z.boolean(),
});
export type DocumentsReviewedRow = z.infer<typeof DocumentsReviewedRow>;

/** What the redaction check finds, named as the pack's FR-49 finding kinds. */
export const SensitiveKind = z.enum(RULE_FINDING_KINDS["FR-49"]);
export type SensitiveKind = z.infer<typeof SensitiveKind>;

/**
 * One thing the redaction check found: the file, the record it belongs to (a ticket or document
 * id, else the path), its kind and what it looks like (`password`, `mobile number`). The text
 * itself is in the finding's quote, so the assessor can find and redact it.
 */
export const RedactionRow = z.strictObject({
  path: z.string().min(1),
  subject: z.string().min(1).max(200),
  kind: SensitiveKind,
  what: z.string().min(1).max(60),
});
export type RedactionRow = z.infer<typeof RedactionRow>;

/**
 * The free text of a decided control an export writes: its justification, and the assessor's
 * control details that are words rather than a choice (#172, #173).
 */
export const ExportedText = z.enum([
  "justification",
  ...ControlDetailsField.extract(["implementation", "provider", "businessDecision", "remediation"])
    .options,
]);
export type ExportedText = z.infer<typeof ExportedText>;

/**
 * What the redaction check found in the text an export is about to write (FR-49, SR-10): the
 * control and the field that hold it, its kind and what it looks like. Never the text itself.
 */
export const RedactionNotice = z.strictObject({
  ismId: IsmId,
  field: ExportedText,
  kind: SensitiveKind,
  what: z.string().min(1).max(60),
});
export type RedactionNotice = z.infer<typeof RedactionNotice>;
