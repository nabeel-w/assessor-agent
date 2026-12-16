import {
  aaError,
  type DocumentId,
  type DocumentSetRow,
  type DocumentSetState,
  definedFields,
  type ExpectedDocument,
  err,
  ok,
  only,
  PlainDate,
} from "@aa/core";
import type { RuleDocument } from "#src/input.ts";
import { type DocumentMetadata, documentMetadata, frontLine } from "#src/metadata.ts";
import { inOrder, originalFirst } from "#src/order.ts";
import { type Column, defineRule, type FindingDraft } from "#src/rule.ts";
import { columnOf, type TextTable, textTables } from "#src/text-tables.ts";

/**
 * FR-41, PRD tasks 2 and 7: the document set and currency check. Every document the assessor's
 * expected-documents list asks for is looked up by its document id (or, for a file that states
 * no id, its title); every governance document's next review date, and every certificate in a
 * certificate inventory, is compared with the assessment date. Drafts are listed as such here
 * and flagged by FR-40.
 */

/** What FR-41 needs beyond the evidence; the assessor sets both for the engagement. */
export interface DocumentSetInput {
  /** The day the assessment is made: a review or expiry before it is overdue. */
  readonly assessmentDate: PlainDate;
  /** The documents the engagement expects, for example the SSP and the incident response plan. */
  readonly expectedDocuments: readonly ExpectedDocument[];
}

const KINDS = ["missing-document", "review-overdue", "certificate-expired"] as const;
type Kind = (typeof KINDS)[number];

/** Headers of a certificate inventory's name column and expiry column, in lower case. */
const CERTIFICATE_HEADERS = ["certificate", "certificate name", "common name", "subject", "host"];
const EXPIRY_HEADERS = ["expires", "expiry", "expiry date", "expires on", "valid to", "not after"];

interface Dated {
  readonly document: RuleDocument;
  readonly metadata: DocumentMetadata;
}

const pathOf = ({ document }: Dated) => document.file.originalPath;

/** The copy in force first: the latest approval, then the original of identical copies. */
const inForceFirst = (a: Dated, b: Dated) =>
  inOrder(b.metadata.approved ?? "", a.metadata.approved ?? "") ||
  originalFirst(pathOf(a), pathOf(b));

const lower = (text: string | undefined) => text?.trim().toLowerCase();

function stateOf(metadata: DocumentMetadata, date: PlainDate): DocumentSetState {
  if (metadata.draft) return "draft";
  if (metadata.reviewDue === undefined) return "no-review-date";
  return metadata.reviewDue < date ? "review-overdue" : "current";
}

function documentRow(
  id: DocumentId,
  expected: boolean,
  dated: Dated,
  date: PlainDate,
): DocumentSetRow {
  const { metadata } = dated;
  return {
    item: "document",
    subject: id,
    ...definedFields({ title: metadata.title }),
    expected,
    path: pathOf(dated),
    ...definedFields({
      status: metadata.status,
      approved: metadata.approved,
      due: metadata.reviewDue,
    }),
    state: stateOf(metadata, date),
  };
}

function overdueFinding(row: DocumentSetRow, dated: Dated, date: PlainDate): FindingDraft<Kind> {
  const path = pathOf(dated);
  const quote = frontLine(dated.document, "reviewDue");
  return {
    kind: "review-overdue",
    subject: row.subject,
    paths: [path],
    quotes: quote === undefined ? [] : [{ path, quote }],
    detail: `The next review was due on ${row.due}, before the assessment date (${date}).`,
  };
}

const missingRow = (expected: ExpectedDocument): DocumentSetRow => ({
  item: "document",
  subject: expected.documentId,
  ...definedFields({ title: expected.title.trim() || undefined }),
  expected: true,
  state: "missing",
});

const missingFinding = (id: DocumentId): FindingDraft<Kind> => ({
  kind: "missing-document",
  subject: id,
  paths: [],
  quotes: [],
  detail:
    "The expected-documents list asks for this document; no evidence file states its id or title.",
});

/** A certificate inventory's header: a name column and an expiry column. */
const isInventory = (headers: readonly string[]) =>
  headers.some((header) => CERTIFICATE_HEADERS.includes(header)) &&
  headers.some((header) => EXPIRY_HEADERS.includes(header));

/** The certificates of one inventory table: a name and an expiry date on each row, once each. */
function certificateRows(table: TextTable, date: PlainDate): DocumentSetRow[] {
  const name = columnOf(table, CERTIFICATE_HEADERS);
  const expiry = columnOf(table, EXPIRY_HEADERS);
  if (name === undefined || expiry === undefined) return [];
  const seen = new Set<string>();
  return table.rows.flatMap((cells) => {
    const subject = cells[name]?.slice(0, 200);
    const due = only(PlainDate, cells[expiry]);
    if (!subject || due === undefined || seen.has(`${subject}\t${due}`)) return [];
    seen.add(`${subject}\t${due}`);
    const state: DocumentSetState = due < date ? "expired" : "current";
    return [{ item: "certificate", subject, expected: false, path: table.path, due, state }];
  });
}

const expiredFinding = (row: DocumentSetRow, date: PlainDate): FindingDraft<Kind> => ({
  kind: "certificate-expired",
  subject: row.subject,
  paths: row.path === undefined ? [] : [row.path],
  quotes: row.path === undefined ? [] : [{ path: row.path, quote: row.subject }],
  detail: `The certificate expired on ${row.due}, before the assessment date (${date}).`,
});

/** Governance documents by document id, each group's copy in force first. */
function byDocumentId(dated: readonly Dated[]): Map<DocumentId, Dated[]> {
  const groups = new Map<DocumentId, Dated[]>();
  for (const item of dated) {
    const id = item.metadata.documentId;
    if (id !== undefined) groups.set(id, [...(groups.get(id) ?? []), item]);
  }
  for (const group of groups.values()) group.sort(inForceFirst);
  return groups;
}

/** The copy in force of an expected document: by its id, else a file with no id and its title. */
function findExpected(
  expected: ExpectedDocument,
  groups: ReadonlyMap<DocumentId, Dated[]>,
  dated: readonly Dated[],
): Dated | undefined {
  const title = lower(expected.title);
  const byTitle = dated
    .filter(({ metadata }) => metadata.documentId === undefined && lower(metadata.title) === title)
    .sort(inForceFirst);
  return groups.get(expected.documentId)?.[0] ?? (title ? byTitle[0] : undefined);
}

const COLUMNS: readonly Column<DocumentSetRow>[] = [
  { header: "Item", cell: (row) => row.item },
  { header: "Document ID or certificate", cell: (row) => row.subject },
  { header: "Title", cell: (row) => row.title },
  { header: "Expected", cell: (row) => row.expected },
  { header: "File", cell: (row) => row.path },
  { header: "Status", cell: (row) => row.status },
  { header: "Approved", cell: (row) => row.approved },
  { header: "Review due or expires", cell: (row) => row.due },
  { header: "State", cell: (row) => row.state },
];

export const documentSet = defineRule({
  id: "FR-41",
  version: 1,
  title: "Document set and currency",
  kinds: KINDS,
  columns: COLUMNS,
  evaluate: ({ documents, documentSet: config }) => {
    if (config === undefined) {
      return err(
        aaError(
          "USER_INVALID_ARGUMENT",
          "The document set check needs the assessment date and the expected-documents list",
        ),
      );
    }
    const date = config.assessmentDate;
    const sorted = [...documents].sort((a, b) => inOrder(a.file.originalPath, b.file.originalPath));
    const dated = sorted.map((document) => ({ document, metadata: documentMetadata(document) }));
    const groups = byDocumentId(dated);
    const rows: DocumentSetRow[] = [];
    const findings: FindingDraft<Kind>[] = [];
    const addDocument = (id: DocumentId, expected: boolean, inForce: Dated) => {
      const row = documentRow(id, expected, inForce, date);
      rows.push(row);
      if (row.state === "review-overdue") findings.push(overdueFinding(row, inForce, date));
    };
    const expectedIds = new Set<DocumentId>();
    for (const expected of config.expectedDocuments) {
      expectedIds.add(expected.documentId);
      const inForce = findExpected(expected, groups, dated);
      if (inForce !== undefined) addDocument(expected.documentId, true, inForce);
      else {
        rows.push(missingRow(expected));
        findings.push(missingFinding(expected.documentId));
      }
    }
    for (const [id, group] of [...groups].sort(([a], [b]) => inOrder(a, b))) {
      if (!expectedIds.has(id)) addDocument(id, false, group[0] as Dated);
    }
    for (const table of sorted.flatMap((document) => textTables(document, isInventory))) {
      for (const row of certificateRows(table, date)) {
        rows.push(row);
        if (row.state === "expired") findings.push(expiredFinding(row, date));
      }
    }
    return ok({ rows, findings });
  },
});
