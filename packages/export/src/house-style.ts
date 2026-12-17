import type { JustificationRow } from "@aa/core";
import type { DecidedControls } from "#src/decided.ts";

/**
 * The firm's house style on the exported justifications (FR-47, PRD task 11): where the
 * justification wording rule worded a decided control's outcome in full, from the firm's template
 * and the values the assessor gave it, the matrix and the report show that wording. Wording with
 * a value still missing (shown `[name]`) is not used: the decision's own justification stays. A
 * wording for another outcome than the one the assessor decided is never used either.
 */
export function withHouseStyle(
  decided: DecidedControls,
  justifications: readonly JustificationRow[],
): DecidedControls {
  const complete = new Map(
    justifications.filter((row) => row.missing.length === 0).map((row) => [row.ismId, row]),
  );
  const rows = decided.rows.map((row) => {
    const worded = complete.get(row.control.ismId);
    return worded?.outcome === row.outcome.outcome
      ? { ...row, justification: worded.wording }
      : row;
  });
  return { ...decided, rows };
}
