import { z } from "zod";
import { PlainDate } from "#src/schemas/eval-labels.ts";

/**
 * One row of the document set and currency check (FR-41, PRD tasks 2 and 7): a governance
 * document (by its document id) or a certificate, and where it stands on the assessment date.
 * Rows are client text, shown to the assessor and never logged.
 */

/** What a row is about. */
export const DocumentSetItem = z.enum(["document", "certificate"]);
export type DocumentSetItem = z.infer<typeof DocumentSetItem>;

/**
 * Where a row stands: `missing` (expected but not supplied), `draft` (not approved),
 * `review-overdue` (its next review was due before the assessment date), `no-review-date`,
 * `expired` (a certificate that expired before the assessment date) or `current`.
 */
export const DocumentSetState = z.enum([
  "current",
  "missing",
  "draft",
  "review-overdue",
  "no-review-date",
  "expired",
]);
export type DocumentSetState = z.infer<typeof DocumentSetState>;

export const DocumentSetRow = z.strictObject({
  item: DocumentSetItem,
  /** The document id, or the certificate's name. */
  subject: z.string().min(1),
  title: z.string().min(1).optional(),
  /** On the assessor's expected-documents list. */
  expected: z.boolean(),
  /** The file that holds it; none for a missing document. */
  path: z.string().min(1).optional(),
  status: z.string().min(1).optional(),
  approved: PlainDate.optional(),
  /** The next review date of a document, or the expiry date of a certificate. */
  due: PlainDate.optional(),
  state: DocumentSetState,
});
export type DocumentSetRow = z.infer<typeof DocumentSetRow>;
