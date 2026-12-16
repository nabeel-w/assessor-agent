import { DocumentId, definedFields, type EvidenceKind, only, PlainDate } from "@aa/core";
import { ownLines, type RuleDocument } from "#src/input.ts";

/**
 * The facts a document states on its front page (FR-40 metadata extraction; FR-41 reads the same
 * dates): `Document ID: POL-004`, `Version: 2.1`, `Status: Approved`, `Approved: 2026-04-20`,
 * `Next review due: 2027-04-20`, `Owner: <name>, <role>`, and its title. Only the first lines are
 * read, so a field named deep in a log or a ticket is not taken for the document's own.
 */
export interface DocumentMetadata {
  readonly title?: string;
  readonly kind?: EvidenceKind;
  readonly documentId?: DocumentId;
  readonly version?: string;
  readonly status?: string;
  readonly approved?: PlainDate;
  readonly reviewDue?: PlainDate;
  readonly owner?: string;
  /** Marked as a draft: a status that says draft, or a line that reads DRAFT alone. */
  readonly draft: boolean;
  /** The line that marks it as a draft, as the document writes it, for a finding's quote. */
  readonly draftMark?: string;
}

/** How many of a document's first lines hold its front page. */
export const FRONT_LINES = 40;

/** Each front-page field and the labels a document may give it. */
const FIELDS = {
  documentId: /^(?:document id|document number|doc id)\s*:\s*(.+)$/i,
  version: /^(?:version|revision)\s*:\s*(.+)$/i,
  status: /^(?:document status|status)\s*:\s*(.+)$/i,
  approved: /^(?:approved|approval date|date approved)\s*:\s*(.+)$/i,
  reviewDue: /^(?:next review due|next review date|next review|review due)\s*:\s*(.+)$/i,
  owner: /^(?:document owner|owner|author)\s*:\s*(.+)$/i,
  subject: /^subject\s*:\s*(.+)$/i,
} as const;

/** A front-page field `documentMetadata` reads. */
export type FrontField = keyof typeof FIELDS;

type FoundFields = Partial<Record<FrontField, { value: string; line: number }>>;

/** A title's last word to the kind of evidence it names. */
const KIND_BY_LAST_WORD: ReadonlyMap<string, EvidenceKind> = new Map([
  ["policy", "policy"],
  ["plan", "plan"],
  ["standard", "standard"],
  ["procedure", "procedure"],
]);

const DRAFT = /\bdraft\b/i;
const DRAFT_MARK = /^draft$/i;

/** The heading text of a line: Markdown `#` marks and an `<organisation> - ` prefix removed. */
function titleOf(line: string): string {
  const heading = line.replace(/^#+\s*/, "");
  const dash = heading.lastIndexOf(" - ");
  return dash === -1 ? heading : heading.slice(dash + 3).trim();
}

function kindOf(title: string | undefined): EvidenceKind | undefined {
  const lastWord = title?.split(/\s+/).at(-1)?.toLowerCase();
  return lastWord === undefined ? undefined : KIND_BY_LAST_WORD.get(lastWord);
}

const frontLines = (document: RuleDocument) => ownLines(document).slice(0, FRONT_LINES);

/** Each field's first value in `lines`, and the index of the line that states it. */
function frontFields(lines: readonly string[]): FoundFields {
  const found: FoundFields = {};
  lines.forEach((line, index) => {
    for (const [field, pattern] of Object.entries(FIELDS) as [FrontField, RegExp][]) {
      const value = pattern.exec(line)?.[1]?.trim();
      if (value !== undefined && found[field] === undefined) found[field] = { value, line: index };
    }
  });
  return found;
}

/** The front-page line that states `field`, as the document writes it, for a finding's quote. */
export function frontLine(document: RuleDocument, field: FrontField): string | undefined {
  const lines = frontLines(document);
  const index = frontFields(lines)[field]?.line;
  return index === undefined ? undefined : lines[index];
}

/** The front-page facts of `document`, from its first `FRONT_LINES` lines. */
export function documentMetadata(document: RuleDocument): DocumentMetadata {
  const lines = frontLines(document);
  const found = frontFields(lines);
  const idLine = found.documentId?.line;
  const heading = idLine === undefined || idLine === 0 ? undefined : lines[idLine - 1];
  const title = heading === undefined ? found.subject?.value : titleOf(heading);
  const status = found.status;
  const draftMark =
    status !== undefined && DRAFT.test(status.value)
      ? lines[status.line]
      : lines.find((line) => DRAFT_MARK.test(line));
  return {
    ...definedFields({
      title,
      kind: kindOf(heading === undefined ? undefined : title),
      documentId: only(DocumentId, found.documentId?.value),
      version: found.version?.value,
      status: status?.value,
      approved: only(PlainDate, found.approved?.value),
      reviewDue: only(PlainDate, found.reviewDue?.value),
      owner: found.owner?.value,
      draftMark,
    }),
    draft: draftMark !== undefined,
  };
}
