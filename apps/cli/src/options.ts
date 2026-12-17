import { IsmVersion, PlainDate } from "@aa/core";
import { InvalidArgumentError } from "@commander-js/extra-typings";

/** Parses `--ism <version>`: an ISM release as ASD dates it. */
export function parseIsmVersion(value: string): IsmVersion {
  const parsed = IsmVersion.safeParse(value);
  if (!parsed.success) throw new InvalidArgumentError("expected YYYY.MM or YYYY.MM.DD");
  return parsed.data;
}

/** Help text of every `--json` option of the engagement commands. */
export const JSON_HELP = "print the result (or the error) as JSON";

/** Help text of every `--engagement <id>` option. */
export const ENGAGEMENT_HELP = "engagement id";

/** Parses a day option (`--as-of`, `--due`): an ISO date, YYYY-MM-DD. */
export function parseDate(value: string): PlainDate {
  const parsed = PlainDate.safeParse(value);
  if (!parsed.success) throw new InvalidArgumentError("expected a date as YYYY-MM-DD");
  return parsed.data;
}
