import { type DocumentsReviewedRow, definedFields, ok } from "@aa/core";
import type { RuleDocument } from "#src/input.ts";
import { documentMetadata } from "#src/metadata.ts";
import { inPathOrder } from "#src/order.ts";
import { type Column, defineRule } from "#src/rule.ts";

/**
 * FR-49, PRD task 13: the documents-reviewed appendix of the report. One row per evidence file,
 * in path order, with the title, kind, document id, version and approval date its front page states
 * (the same facts as the evidence register, FR-40), its marking and its SHA-256, so a reader can
 * tell exactly which version was reviewed.
 */

function appendixRow(document: RuleDocument): DocumentsReviewedRow {
  const { file } = document;
  const { title, kind, documentId, version, approved } = documentMetadata(document);
  return {
    path: file.originalPath,
    ...definedFields({ title, kind, documentId, version, approved }),
    label: file.label,
    sha256: file.sha256,
    readable: file.parseStatus === "parsed",
  };
}

const COLUMNS: readonly Column<DocumentsReviewedRow>[] = [
  { header: "Document", cell: (row) => row.title ?? row.path },
  { header: "Type", cell: (row) => row.kind },
  { header: "Document ID", cell: (row) => row.documentId },
  { header: "Version", cell: (row) => row.version },
  { header: "Approved", cell: (row) => row.approved },
  { header: "File", cell: (row) => row.path },
  { header: "Marking", cell: (row) => row.label },
  { header: "SHA-256", cell: (row) => row.sha256 },
  { header: "Text read", cell: (row) => row.readable },
];

export const documentsReviewed = defineRule({
  id: "FR-49",
  version: 1,
  title: "Documents reviewed",
  kinds: [],
  columns: COLUMNS,
  evaluate: ({ documents }) => {
    return ok({ rows: inPathOrder(documents).map(appendixRow), findings: [] });
  },
});
