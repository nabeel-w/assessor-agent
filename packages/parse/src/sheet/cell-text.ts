import type { CellValue } from "hucre";

const MIDNIGHT_UTC = /T00:00:00\.000Z$/;

/** A date as ISO 8601: the day alone when the time is midnight UTC; empty if the date is invalid. */
function dateText(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  const iso = date.toISOString();
  return MIDNIGHT_UTC.test(iso) ? iso.slice(0, 10) : iso;
}

/**
 * What a reader sees in a cell, from the value the file stores; for a formula that is its cached
 * result, since formulas are never evaluated.
 */
export function cellText(value: CellValue | undefined): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return dateText(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return String(value);
}
