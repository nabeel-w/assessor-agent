import {
  byCodeUnit,
  type ControlMatrixRow,
  DocumentId,
  type GapRequestRow,
  IsmId,
  ok,
  type RuleFinding,
} from "@aa/core";
import { distinctSorted } from "#src/order.ts";
import { type Column, defineRule, type EarlierOutputs } from "#src/rule.ts";
import { controlMatrix } from "#src/rules/control-matrix.ts";

/**
 * FR-25 without a model: a request for information drafted from each gap the rules before it
 * found (a missing or out-of-date document, an expired certificate, a control the annex leaves
 * out, a reference that does not hold), linked to the controls it would resolve and ranked by how
 * many that is. A gap about a control resolves that control; a gap about a document resolves the
 * controls whose rows in the client's control sheet (FR-42) cite that document's id. It runs last
 * in a task, reading the earlier outputs; the model may redraft the wording later (Phase 5), never
 * the links or the rank.
 */

/** The kinds of finding a request can close, in the order requests of equal rank are listed. */
const GAP_KINDS: readonly string[] = [
  "missing-document",
  "review-overdue",
  "certificate-expired",
  "not-covered",
  "reference-missing",
  "reference-unsupported",
];

type Draft = Omit<GapRequestRow, "rank">;

/** The document ids a sheet row's cells cite. */
const citedIds = (row: ControlMatrixRow) =>
  [row.statement, row.evidence, row.justification]
    .flatMap((cell) => cell?.split(/[^A-Za-z0-9-]+/) ?? [])
    .filter((word) => DocumentId.safeParse(word).success);

/** The controls a finding's gap concerns: the control it names, or those that cite its document. */
function controlsOf(finding: RuleFinding, rows: readonly ControlMatrixRow[]): string[] {
  if (IsmId.safeParse(finding.subject).success) return [finding.subject];
  const documentId = finding.subject.split(" ")[0] ?? "";
  if (!DocumentId.safeParse(documentId).success) return [];
  return distinctSorted(
    rows.filter((row) => citedIds(row).includes(documentId)).map((row) => row.ismId),
  );
}

const draftOf = (finding: RuleFinding, rows: readonly ControlMatrixRow[]): Draft => ({
  ruleId: finding.ruleId,
  kind: finding.kind,
  subject: finding.subject,
  question: `${finding.subject}: ${finding.detail} Please supply the evidence or explain.`,
  ismIds: controlsOf(finding, rows) as Draft["ismIds"],
});

/** The most controls first, then by kind, then by subject. */
const rankOrder = (a: Draft, b: Draft) =>
  b.ismIds.length - a.ismIds.length ||
  GAP_KINDS.indexOf(a.kind) - GAP_KINDS.indexOf(b.kind) ||
  byCodeUnit(a.subject, b.subject);

function drafts(earlier: EarlierOutputs): GapRequestRow[] {
  const sheet = earlier.find((output) => output.engine === controlMatrix.engine);
  const rows = (sheet?.rows ?? []) as readonly ControlMatrixRow[];
  return earlier
    .flatMap((output) => output.findings)
    .filter((finding) => GAP_KINDS.includes(finding.kind))
    .map((finding) => draftOf(finding, rows))
    .sort(rankOrder)
    .map((draft, index) => ({ rank: index + 1, ...draft }));
}

const COLUMNS: readonly Column<GapRequestRow>[] = [
  { header: "Rank", cell: (row) => row.rank },
  { header: "Request", cell: (row) => row.question },
  { header: "Controls", cell: (row) => row.ismIds.join(", ") },
  { header: "From", cell: (row) => `${row.ruleId} ${row.kind}` },
];

export const gapRequests = defineRule({
  id: "FR-45",
  version: 1,
  title: "Gap requests",
  kinds: [],
  columns: COLUMNS,
  evaluate: (_input, earlier) => ok({ rows: drafts(earlier), findings: [] }),
});
