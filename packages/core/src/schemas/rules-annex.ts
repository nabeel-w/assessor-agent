import { z } from "zod";
import { DocumentId } from "#src/schemas/eval-labels.ts";
import { IsmId } from "#src/schemas/ism.ts";

/**
 * What the rules that line up the client's annex report (PRD, "Lining up the client's annex"):
 * the client's control spreadsheet as one row per control (FR-42, task 3) and each "see document
 * X, section Y" an implementation statement makes, with what that section says (FR-44, task 6).
 * Like every rule output, these hold client text and are never logged.
 */

/** A field of the client's control spreadsheet that a column can be mapped to (FR-42). */
export const ControlColumn = z.enum([
  "controlId",
  "title",
  "status",
  "statement",
  "evidence",
  "quality",
  "justification",
]);
export type ControlColumn = z.infer<typeof ControlColumn>;

/** Which column holds each field, by its header as the sheet writes it. */
export const ColumnMapping = z.partialRecord(ControlColumn, z.string().min(1).max(200));
export type ColumnMapping = z.infer<typeof ColumnMapping>;

/**
 * The column mapping the assessor confirmed for one control spreadsheet (FR-42), by the file's
 * stored path. It must say which column holds the control ids.
 */
export const ConfirmedColumnMapping = z
  .strictObject({ path: z.string().min(1), columns: ColumnMapping })
  .refine((mapping) => mapping.columns.controlId !== undefined, "map the control id column");
export type ConfirmedColumnMapping = z.infer<typeof ConfirmedColumnMapping>;

/** Whether a row was read with a mapping the rule proposed or one the assessor confirmed. */
export const MappingState = z.enum(["proposed", "confirmed"]);
export type MappingState = z.infer<typeof MappingState>;

const cellText = z.string().min(1);

/**
 * One control of the client's spreadsheet, normalised (FR-42): its ISM id, the id as the sheet
 * writes it, and the mapped fields the row gives.
 */
export const ControlMatrixRow = z.strictObject({
  path: z.string().min(1),
  ismId: IsmId,
  writtenAs: cellText,
  mapping: MappingState,
  title: cellText.optional(),
  status: cellText.optional(),
  statement: cellText.optional(),
  evidence: cellText.optional(),
  quality: cellText.optional(),
  justification: cellText.optional(),
});
export type ControlMatrixRow = z.infer<typeof ControlMatrixRow>;

/**
 * What a cross-reference resolves to (FR-44): a section whose text shares the claim's subject
 * (`supported`), one that does not (`unsupported`), a sentence that claims nothing beyond the
 * reference (`no-claim`), a section the document lacks, or a document that was not supplied.
 */
export const CrossReferenceStatus = z.enum([
  "supported",
  "unsupported",
  "no-claim",
  "section-missing",
  "document-missing",
]);
export type CrossReferenceStatus = z.infer<typeof CrossReferenceStatus>;

/** A section number as documents write it: `2`, `3.2`, `7.1.4`. */
export const SectionNumber = z.string().regex(/^\d{1,3}(?:\.\d{1,3}){0,5}$/);
export type SectionNumber = z.infer<typeof SectionNumber>;

/**
 * One "see document X, section Y" (FR-44): the sentence that makes it, the document and section
 * it names, and, where the section exists, its heading and the text it actually holds.
 */
export const CrossReferenceRow = z.strictObject({
  path: z.string().min(1),
  quote: z.string().min(1).max(500),
  documentId: DocumentId,
  section: SectionNumber,
  status: CrossReferenceStatus,
  targetPath: z.string().min(1).optional(),
  sectionTitle: z.string().min(1).optional(),
  sectionText: z.string().min(1).max(500).optional(),
});
export type CrossReferenceRow = z.infer<typeof CrossReferenceRow>;
