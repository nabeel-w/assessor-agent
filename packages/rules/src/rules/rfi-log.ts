import { byCodeUnit, definedFields, ok, type PlainDate, type Rfi, type RfiLogRow } from "@aa/core";
import { distinctSorted } from "#src/order.ts";
import { type Column, defineRule, type FindingDraft } from "#src/rule.ts";

/**
 * FR-45, PRD task 9: the RFI log. Every request for information raised in the engagement, numbered
 * RFI-001 onwards in the order it was raised (so a number never changes once given), with its
 * status, the controls it would resolve and how long it has been open. Its findings are the chase
 * list: one per request still open, the overdue ones first, then the longest open.
 */

const KINDS = ["overdue-rfi", "open-rfi"] as const;
type Kind = (typeof KINDS)[number];

const day = (date: PlainDate) => Temporal.PlainDate.from(date);

/** Whole days from `from` to `to`; none if `to` comes first. */
const daysBetween = (from: PlainDate, to: PlainDate) =>
  Math.max(0, day(from).until(day(to), { largestUnit: "days" }).days);

const isBefore = (date: PlainDate, other: PlainDate) =>
  Temporal.PlainDate.compare(day(date), day(other)) < 0;

/** `RFI-001`: three digits, more once there are a thousand requests. */
const rfiNumber = (index: number) => `RFI-${String(index + 1).padStart(3, "0")}`;

/** Requests in the order they were raised; ids are time-ordered, so they break a tie. */
const raisedOrder = (a: Rfi, b: Rfi) =>
  byCodeUnit(a.raisedAt, b.raisedAt) || byCodeUnit(a.id, b.id);

/** Every request with its number, in the order raised: how `aa rfi` finds "RFI-003". */
export const numberedRfis = (rfis: readonly Rfi[]): { number: string; rfi: Rfi }[] =>
  [...rfis].sort(raisedOrder).map((rfi, index) => ({ number: rfiNumber(index), rfi }));

function logRow({ number, rfi }: { number: string; rfi: Rfi }, asOf: PlainDate): RfiLogRow {
  return {
    number,
    status: rfi.status,
    question: rfi.question,
    ismIds: distinctSorted(rfi.ismIds),
    raisedAt: rfi.raisedAt,
    daysOpen: daysBetween(rfi.raisedAt, rfi.closedAt ?? asOf),
    ...definedFields({ due: rfi.due, closedAt: rfi.closedAt, answer: rfi.answer }),
  };
}

const isOverdue = (row: RfiLogRow, asOf: PlainDate) =>
  row.due !== undefined && isBefore(row.due, asOf);

/** The chase list's order: overdue first, then the longest open, then by number. */
const chaseOrder = (asOf: PlainDate) => (a: RfiLogRow, b: RfiLogRow) =>
  Number(isOverdue(b, asOf)) - Number(isOverdue(a, asOf)) ||
  b.daysOpen - a.daysOpen ||
  byCodeUnit(a.number, b.number);

const controlsText = (ismIds: readonly string[]) =>
  ismIds.length === 0 ? "no control linked" : `would resolve ${ismIds.join(", ")}`;

function chaseFinding(row: RfiLogRow, asOf: PlainDate): FindingDraft<Kind> {
  const overdue = isOverdue(row, asOf);
  const due = row.due === undefined ? "" : `, due ${row.due}`;
  return {
    kind: overdue ? "overdue-rfi" : "open-rfi",
    subject: row.number,
    paths: [],
    quotes: [],
    detail: `Open for ${row.daysOpen} days on ${asOf}${due}; ${controlsText(row.ismIds)}.`,
  };
}

const COLUMNS: readonly Column<RfiLogRow>[] = [
  { header: "RFI", cell: (row) => row.number },
  { header: "Status", cell: (row) => row.status },
  { header: "Question", cell: (row) => row.question },
  { header: "Controls", cell: (row) => row.ismIds.join(", ") },
  { header: "Raised", cell: (row) => row.raisedAt },
  { header: "Due", cell: (row) => row.due },
  { header: "Closed", cell: (row) => row.closedAt },
  { header: "Days open", cell: (row) => row.daysOpen },
  { header: "Answer", cell: (row) => row.answer },
];

export const rfiLog = defineRule({
  id: "FR-45",
  version: 1,
  title: "RFI log",
  kinds: KINDS,
  columns: COLUMNS,
  needs: "rfiLog",
  evaluate: ({ rfiLog: log }) => {
    const rows = numberedRfis(log.rfis).map((numbered) => logRow(numbered, log.asOf));
    const findings = rows
      .filter((row) => row.status === "open")
      .sort(chaseOrder(log.asOf))
      .map((row) => chaseFinding(row, log.asOf));
    return ok({ rows, findings });
  },
});
