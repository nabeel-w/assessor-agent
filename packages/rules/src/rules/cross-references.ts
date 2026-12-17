import {
  type CrossReferenceRow,
  type CrossReferenceStatus,
  type DocumentId,
  definedFields,
  type EvidenceQuote,
  ok,
} from "@aa/core";
import type { RuleDocument } from "#src/input.ts";
import { documentMetadata } from "#src/metadata.ts";
import { pagedLines } from "#src/own-text.ts";
import {
  type Reference,
  referencesIn,
  type Section,
  sectionOf,
  sentencesOf,
  subjectWords,
  supports,
} from "#src/references.ts";
import { type Column, defineRule, type FindingDraft } from "#src/rule.ts";

/**
 * FR-44, PRD task 6: every "see document X, section Y" in the evidence, followed to the document
 * with that id and the section with that number, quoting what the section actually says. A
 * reference to a document that was not supplied, or to a section the document lacks, is a
 * `reference-missing` finding; a section that shares no subject word with the sentence's claim
 * is `reference-unsupported`.
 */

const KINDS = ["reference-missing", "reference-unsupported"] as const;
type Kind = (typeof KINDS)[number];

/** EvidenceQuote and the row's text columns hold at most this much. */
const MAX_QUOTE = 500;
const cut = (text: string) => text.slice(0, MAX_QUOTE);

const pathOf = (document: RuleDocument) => document.file.originalPath;

/** One reference as the rule resolved it, with the section it found. */
interface Resolved {
  readonly row: CrossReferenceRow;
  readonly section?: Section;
}

/** The supplied documents by the id their front page gives, in input order. */
function byDocumentId(documents: readonly RuleDocument[]): Map<DocumentId, RuleDocument[]> {
  const found = new Map<DocumentId, RuleDocument[]>();
  for (const document of documents) {
    const id = documentMetadata(document).documentId;
    if (id !== undefined) found.set(id, [...(found.get(id) ?? []), document]);
  }
  return found;
}

/** Follows `reference` to its section, in the first document with that id that has it. */
function resolve(
  path: string,
  reference: Reference,
  claim: readonly string[],
  targets: readonly RuleDocument[],
): Resolved {
  const base = {
    path,
    quote: cut(reference.sentence),
    documentId: reference.documentId,
    section: reference.section,
  };
  const status = (value: CrossReferenceStatus, target?: RuleDocument, section?: Section) => ({
    row: {
      ...base,
      status: value,
      ...definedFields({
        targetPath: target === undefined ? undefined : pathOf(target),
        sectionTitle: section?.title,
        sectionText: section === undefined ? undefined : cut(section.lines.join(" ")) || undefined,
      }),
    },
    ...definedFields({ section }),
  });
  const [first] = targets;
  if (first === undefined) return status("document-missing");
  for (const target of targets) {
    const section = sectionOf(pagedLines(target), reference.section);
    if (section === undefined) continue;
    if (claim.length === 0) return status("no-claim", target, section);
    return status(supports(section, claim) ? "supported" : "unsupported", target, section);
  }
  return status("section-missing", first);
}

const findingDetail: Partial<Record<CrossReferenceStatus, (row: CrossReferenceRow) => string>> = {
  "document-missing": (row) => `${row.documentId}, which the sentence cites, was not supplied.`,
  "section-missing": (row) => `${row.documentId} has no section ${row.section}.`,
  unsupported: (row) =>
    `Section ${row.section} of ${row.documentId} ("${row.sectionTitle}") does not speak to what the sentence says it covers.`,
};

function findingOf({ row, section }: Resolved): FindingDraft<Kind> | undefined {
  const detail = findingDetail[row.status];
  if (detail === undefined) return undefined;
  const cited: EvidenceQuote = { path: row.path, quote: row.quote };
  const target = row.targetPath;
  const said = section?.lines[0];
  return {
    kind: row.status === "unsupported" ? "reference-unsupported" : "reference-missing",
    subject: `${row.documentId} section ${row.section}`,
    paths: target === undefined ? [row.path] : [row.path, target],
    quotes:
      row.status === "unsupported" && target !== undefined && said !== undefined
        ? [cited, { path: target, quote: cut(said) }]
        : [cited],
    detail: detail(row).slice(0, 300),
  };
}

/** Every reference `document` makes, once each, resolved against `targets`. */
function referencesOf(
  document: RuleDocument,
  targets: ReadonlyMap<DocumentId, readonly RuleDocument[]>,
): Resolved[] {
  const seen = new Set<string>();
  const resolved: Resolved[] = [];
  for (const sentence of pagedLines(document).flatMap((line) => sentencesOf(line.text))) {
    const { references, claim } = referencesIn(sentence);
    const words = subjectWords(claim);
    for (const reference of references) {
      const key = JSON.stringify([sentence, reference.documentId, reference.section]);
      if (seen.has(key)) continue;
      seen.add(key);
      const candidates = targets.get(reference.documentId) ?? [];
      resolved.push(resolve(pathOf(document), reference, words, candidates));
    }
  }
  return resolved;
}

const COLUMNS: readonly Column<CrossReferenceRow>[] = [
  { header: "File", cell: (row) => row.path },
  { header: "Sentence", cell: (row) => row.quote },
  { header: "Document ID", cell: (row) => row.documentId },
  { header: "Section", cell: (row) => row.section },
  { header: "Result", cell: (row) => row.status },
  { header: "Target file", cell: (row) => row.targetPath },
  { header: "Section heading", cell: (row) => row.sectionTitle },
  { header: "What the section says", cell: (row) => row.sectionText },
];

export const crossReferences = defineRule({
  id: "FR-44",
  version: 1,
  title: "Cross-references",
  kinds: KINDS,
  columns: COLUMNS,
  evaluate: ({ documents }) => {
    const targets = byDocumentId(documents);
    const resolved = documents.flatMap((document) => referencesOf(document, targets));
    return ok({
      rows: resolved.map((item) => item.row),
      findings: resolved.flatMap((item) => findingOf(item) ?? []),
    });
  },
});
