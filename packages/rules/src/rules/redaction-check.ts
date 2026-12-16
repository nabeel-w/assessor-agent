import { ok, type RedactionRow, type SensitiveKind } from "@aa/core";
import { ownLines, type RuleDocument } from "#src/input.ts";
import { documentMetadata, FRONT_LINES } from "#src/metadata.ts";
import { inPathOrder } from "#src/order.ts";
import { type Column, defineRule, type FindingDraft } from "#src/rule.ts";
import { findSensitive } from "#src/sensitive.ts";

/**
 * FR-49, PRD task 14: the redaction check. Every evidence file's text, files inside archives and
 * emails included, is searched for secrets and personal information before anything quoting it
 * is exported. One finding per file and kind, quoting each place, named by the file's record id
 * (a ticket or document id) so the assessor can find and redact it at the source.
 */

const KINDS = ["secret", "personal-information"] as const satisfies readonly SensitiveKind[];

/** A record's own id on its front page: `Incident ticket: INC-2026-0012`. */
const RECORD_ID = /^[A-Za-z][A-Za-z ]{0,40}:\s*([A-Z]{2,6}-\d{4}-\d{3,6})$/;

/** What names a file in a finding: its document id, else its record id, else its path. */
function subjectOf(document: RuleDocument): string {
  const recordId = ownLines(document)
    .slice(0, FRONT_LINES)
    .map((line) => RECORD_ID.exec(line)?.[1])
    .find((id) => id !== undefined);
  return documentMetadata(document).documentId ?? recordId ?? document.file.originalPath;
}

const DETAIL: Readonly<Record<SensitiveKind, string>> = {
  secret: "A secret (a password, key or token) is written in the file; redact it before export.",
  "personal-information":
    "Personal information is recorded in the file; redact it before export unless it is needed.",
};

const distinct = <T>(items: readonly T[], key: (item: T) => string): T[] => [
  ...new Map(items.map((item) => [key(item), item])).values(),
];

function checkDocument(document: RuleDocument) {
  const path = document.file.originalPath;
  const found = document.chunks.flatMap((chunk) => findSensitive(chunk.text));
  if (found.length === 0) return { rows: [], findings: [] };
  const subject = subjectOf(document).slice(0, 200);
  const rows: RedactionRow[] = distinct(found, (f) => `${f.kind}\n${f.what}`).map((f) => ({
    path,
    subject,
    kind: f.kind,
    what: f.what,
  }));
  const findings: FindingDraft<SensitiveKind>[] = KINDS.flatMap((kind) => {
    const quotes = distinct(
      found.filter((f) => f.kind === kind).map((f) => f.quote.slice(0, 500)),
      (quote) => quote,
    );
    return quotes.length === 0
      ? []
      : [
          {
            kind,
            subject,
            paths: [path],
            quotes: quotes.map((quote) => ({ path, quote })),
            detail: DETAIL[kind],
          },
        ];
  });
  return { rows, findings };
}

const COLUMNS: readonly Column<RedactionRow>[] = [
  { header: "Kind", cell: (row) => row.kind },
  { header: "What", cell: (row) => row.what },
  { header: "Record", cell: (row) => row.subject },
  { header: "File", cell: (row) => row.path },
];

export const redactionCheck = defineRule({
  id: "FR-49",
  version: 1,
  title: "Redaction check",
  kinds: KINDS,
  columns: COLUMNS,
  evaluate: ({ documents }) => {
    const checked = inPathOrder(documents).map(checkDocument);
    return ok({
      rows: checked.flatMap((c) => c.rows),
      findings: checked.flatMap((c) => c.findings),
    });
  },
});
