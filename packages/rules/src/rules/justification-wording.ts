import {
  type HouseStyle,
  type JustificationRequest,
  type JustificationRow,
  type JustifiedOutcome,
  ok,
} from "@aa/core";
import { inOrder } from "#src/order.ts";
import { type Column, defineRule, type FindingDraft } from "#src/rule.ts";

/**
 * FR-47, PRD task 11: justification wording in the firm's house style. Each control whose outcome
 * is Not applicable, Not implemented, Alternate control or Not assessed gets its justification
 * from the firm's template for that outcome (or the default below), with the template's
 * placeholders filled: `{control}` with the control's id, any other from the request's values.
 * A placeholder with no value stays in the wording as `[name]` and is a finding. The model may
 * later draft the values (Phase 5); the wording around them is always the firm's.
 */

const KINDS = ["missing-value"] as const;
type Kind = (typeof KINDS)[number];

/** The wording a firm starts from; its own house style replaces any of them. */
export const DEFAULT_HOUSE_STYLE: Readonly<Record<JustifiedOutcome, string>> = {
  "Not applicable": "{control} is not applicable to the system because {reason}.",
  "Not implemented": "{control} is not implemented: {reason}.",
  "Alternate control":
    "{control} is not implemented as written; its intent is met by an alternate control: {alternate}.",
  "Not assessed": "{control} was not assessed because {reason}.",
};

/** A placeholder in a template: `{reason}`. */
const PLACEHOLDER = /\{([a-z][A-Za-z0-9]*)\}/g;

function worded(
  request: JustificationRequest,
  houseStyle: HouseStyle | undefined,
): JustificationRow {
  const firm = houseStyle?.templates[request.outcome];
  const values: Readonly<Record<string, string>> = { ...request.values, control: request.ismId };
  const missing = new Set<string>();
  const wording = (firm ?? DEFAULT_HOUSE_STYLE[request.outcome]).replace(
    PLACEHOLDER,
    (_, name: string) => {
      const value = values[name];
      if (value === undefined) missing.add(name);
      return value ?? `[${name}]`;
    },
  );
  return {
    ismId: request.ismId,
    outcome: request.outcome,
    wording,
    template: firm === undefined ? "default" : "firm",
    missing: [...missing],
  };
}

const missingFinding = (row: JustificationRow): FindingDraft<Kind> => ({
  kind: "missing-value",
  subject: row.ismId,
  paths: [],
  quotes: [],
  detail: `The ${row.template} template for ${row.outcome} needs a value for ${row.missing.join(", ")}; until given, the wording shows ${row.missing.map((name) => `[${name}]`).join(", ")}.`,
});

const COLUMNS: readonly Column<JustificationRow>[] = [
  { header: "Control", cell: (row) => row.ismId },
  { header: "Outcome", cell: (row) => row.outcome },
  { header: "Justification", cell: (row) => row.wording },
  { header: "Template", cell: (row) => row.template },
  { header: "Missing values", cell: (row) => row.missing.join(", ") },
];

export const justificationWording = defineRule({
  id: "FR-47",
  version: 1,
  title: "Justification wording",
  kinds: KINDS,
  columns: COLUMNS,
  needs: "justifications",
  evaluate: ({ justifications }) => {
    const requests = [...justifications.requests].sort((a, b) => inOrder(a.ismId, b.ismId));
    const rows = requests.map((request) => worded(request, justifications.houseStyle));
    const findings = rows.filter((row) => row.missing.length > 0).map(missingFinding);
    return ok({ rows, findings });
  },
});
