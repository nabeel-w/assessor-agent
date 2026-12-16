import { type ColumnMapping, type ControlColumn, IsmId, only } from "@aa/core";

/**
 * FR-42's reading of a client control spreadsheet, whatever its layout: which column holds each
 * field (proposed from the headers, for the assessor to confirm), and each control id in ISM
 * form (`1507`, `ism-1507` and `ISM 1507` all read as `ISM-1507`).
 */

/** A header in a comparable form: lower case, punctuation as spaces, spaces evened out. */
const headerKey = (header: string): string =>
  header
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * The headers each field is known by, exactly, then the words a header naming it contains. The
 * control id column must name a control or the ISM, so a sheet's plain row number is never
 * taken for control ids.
 */
const HEADERS: readonly (readonly [ControlColumn, readonly string[], RegExp])[] = [
  [
    "controlId",
    ["control", "control id", "control no", "control number", "ism id", "ism control", "ism ref"],
    /\b(?:ism|control) (?:id|identifier|no|number|ref|reference)\b/,
  ],
  ["statement", ["implementation statement", "statement", "implementation"], /\bstatement\b/],
  ["justification", ["justification", "rationale", "reason"], /\bjustif|\brationale\b/],
  ["quality", ["evidence quality", "quality", "evidence grade", "grade"], /\bquality\b|\bgrade\b/],
  ["evidence", ["evidence", "evidence reference", "artefact", "artefacts"], /\bevidence\b/],
  [
    "status",
    ["implementation status", "status", "outcome", "compliance", "assessment outcome"],
    /\bstatus\b|\boutcome\b/,
  ],
  ["title", ["topic", "title", "control title", "control name", "name"], /\btopic\b|\btitle\b/],
];

/** The field `header` names, if any: an exact known header first, then a telling word. */
function fieldOf(header: string, taken: ReadonlySet<ControlColumn>): ControlColumn | undefined {
  const key = headerKey(header);
  const free = HEADERS.filter(([field]) => !taken.has(field));
  return (
    free.find(([, exact]) => exact.includes(key))?.[0] ??
    free.find(([, , words]) => words.test(key))?.[0]
  );
}

/**
 * The mapping a header row suggests: each field to the first header that names it. The rule
 * reads with it until the assessor confirms a mapping (`RuleInput.columnMappings`).
 */
export function proposeColumnMapping(headers: readonly string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  for (const header of headers) {
    const field = fieldOf(header, new Set(Object.keys(mapping) as ControlColumn[]));
    if (field !== undefined) mapping[field] = header;
  }
  return mapping;
}

const DASHES = "\\-\\u2010-\\u2015\\u2212_";
const CONTROL_ID = new RegExp(`^(ISM)?\\s*[${DASHES}]?\\s*(\\d{1,4})$`, "i");

/** A control id in ISM form, and whether the cell wrote it with the ISM prefix. */
export interface NormalisedId {
  readonly ismId: IsmId;
  readonly prefixed: boolean;
}

/**
 * A control id cell in ISM form: `ISM-1507` from `ISM-1507`, `ism-1507`, `ISM 1507`, `ISM1507`
 * or `1507`, and `ISM-0041` from `41` (a spreadsheet stores a number without its leading zeros).
 * Anything else is not a control id.
 */
export function normaliseIsmId(cell: string): NormalisedId | undefined {
  const match = CONTROL_ID.exec(cell.normalize("NFKC").trim());
  if (match === null) return undefined;
  const ismId = only(IsmId, `ISM-${(match[2] ?? "").padStart(4, "0")}`);
  return ismId === undefined ? undefined : { ismId, prefixed: match[1] !== undefined };
}
