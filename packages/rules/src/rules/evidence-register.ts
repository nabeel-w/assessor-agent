import { definedFields, type EvidenceRegisterRow, ok } from "@aa/core";
import { ownLines, type RuleDocument } from "#src/input.ts";
import { type DocumentMetadata, documentMetadata } from "#src/metadata.ts";
import { type Column, defineRule, type FindingDraft } from "#src/rule.ts";

/**
 * FR-40, PRD task 1: the evidence register. One row per evidence file with the facts its front
 * page states; findings for duplicates (a byte-for-byte copy, or the same text in another file)
 * and for drafts (a status that says draft, or a DRAFT mark).
 */

const KINDS = ["duplicate", "draft"] as const;
type Kind = (typeof KINDS)[number];

/** Text shorter than this is too little to call two files the same document. */
const MIN_SAME_TEXT = 200;

/** Code-unit order, the same on every machine and locale. */
const inOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Which of two same files is the original: the shorter path (a copy is usually the longer name). */
const originalFirst = (a: string, b: string) => a.length - b.length || inOrder(a, b);

const pathOf = (document: RuleDocument) => document.file.originalPath;

/** The file's own text with case and white space evened out, for spotting a re-saved copy. */
const sameText = (document: RuleDocument) =>
  ownLines(document).join(" ").replace(/\s+/g, " ").toLowerCase();

/** Groups of two or more documents with the same key, the original first. */
function groupsBy(
  documents: readonly RuleDocument[],
  key: (document: RuleDocument) => string | undefined,
): RuleDocument[][] {
  const groups = new Map<string, RuleDocument[]>();
  for (const document of documents) {
    const value = key(document);
    if (value !== undefined) groups.set(value, [...(groups.get(value) ?? []), document]);
  }
  return [...groups.values()]
    .filter((group) => group.length > 1)
    .map((group) => group.sort((a, b) => originalFirst(pathOf(a), pathOf(b))));
}

/** Copy path to original path: exact copies first, then the same text in another file. */
function duplicates(
  documents: readonly RuleDocument[],
): Map<string, { of: string; exact: boolean }> {
  const found = new Map<string, { of: string; exact: boolean }>();
  const mark = (groups: RuleDocument[][], exact: boolean) => {
    for (const [original, ...copies] of groups) {
      for (const copy of copies)
        found.set(pathOf(copy), { of: pathOf(original as RuleDocument), exact });
    }
  };
  mark(
    groupsBy(documents, (document) => document.file.sha256),
    true,
  );
  const originals = documents.filter((document) => !found.has(pathOf(document)));
  mark(
    groupsBy(originals, (document) => {
      const text = sameText(document);
      return text.length >= MIN_SAME_TEXT ? text : undefined;
    }),
    false,
  );
  return found;
}

const duplicateFinding = (path: string, of: string, exact: boolean): FindingDraft<Kind> => ({
  kind: "duplicate",
  subject: path,
  paths: [of, path],
  quotes: [],
  detail: exact
    ? "A byte-for-byte copy of another evidence file, under a second name."
    : "The same text as another evidence file, in a different file.",
});

const draftFinding = (path: string, metadata: DocumentMetadata): FindingDraft<Kind> => ({
  kind: "draft",
  subject: path,
  paths: [path],
  quotes: metadata.draftMark === undefined ? [] : [{ path, quote: metadata.draftMark }],
  detail:
    metadata.approved === undefined
      ? "The document is marked as a draft and has no approval date."
      : "The document is marked as a draft.",
});

function registerRow(
  document: RuleDocument,
  metadata: DocumentMetadata,
  duplicateOf: string | undefined,
): EvidenceRegisterRow {
  const { file } = document;
  const { draftMark: _mark, draft, ...facts } = metadata;
  return {
    path: file.originalPath,
    mediaType: file.mediaType,
    sizeBytes: file.sizeBytes,
    sha256: file.sha256,
    label: file.label,
    ...facts,
    draft,
    ...definedFields({ duplicateOf }),
  };
}

const COLUMNS: readonly Column<EvidenceRegisterRow>[] = [
  { header: "File", cell: (row) => row.path },
  { header: "Title", cell: (row) => row.title },
  { header: "Kind", cell: (row) => row.kind },
  { header: "Document ID", cell: (row) => row.documentId },
  { header: "Version", cell: (row) => row.version },
  { header: "Status", cell: (row) => row.status },
  { header: "Approved", cell: (row) => row.approved },
  { header: "Review due", cell: (row) => row.reviewDue },
  { header: "Owner", cell: (row) => row.owner },
  { header: "Marking", cell: (row) => row.label },
  { header: "Draft", cell: (row) => row.draft },
  { header: "Duplicate of", cell: (row) => row.duplicateOf },
  { header: "Media type", cell: (row) => row.mediaType },
  { header: "Size (bytes)", cell: (row) => row.sizeBytes },
  { header: "SHA-256", cell: (row) => row.sha256 },
];

export const evidenceRegister = defineRule({
  id: "FR-40",
  version: 1,
  title: "Evidence register",
  kinds: KINDS,
  columns: COLUMNS,
  evaluate: ({ documents }) => {
    const sorted = [...documents].sort((a, b) => inOrder(pathOf(a), pathOf(b)));
    const copies = duplicates(sorted);
    const rows: EvidenceRegisterRow[] = [];
    const findings: FindingDraft<Kind>[] = [];
    for (const document of sorted) {
      const path = pathOf(document);
      const metadata = documentMetadata(document);
      const copy = copies.get(path);
      rows.push(registerRow(document, metadata, copy?.of));
      if (copy !== undefined) findings.push(duplicateFinding(path, copy.of, copy.exact));
      if (metadata.draft) findings.push(draftFinding(path, metadata));
    }
    return ok({ rows, findings });
  },
});
