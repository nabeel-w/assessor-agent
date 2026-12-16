import { compareIsmVersions, controlsFor, type IsmSnapshot } from "@aa/controls";
import {
  aaError,
  type Classification,
  type Control,
  type ControlCoverageRow,
  type CoverageState,
  definedFields,
  err,
  type IsmId,
  type IsmVersion,
  normaliseIsmId,
  ok,
} from "@aa/core";
import type { RuleDocument } from "#src/input.ts";
import { inOrder } from "#src/order.ts";
import { type Column, defineRule, type FindingDraft } from "#src/rule.ts";
import { columnOf, textTables } from "#src/text-tables.ts";

/**
 * FR-43, PRD task 4: coverage, rescinded-control and revision checks against the engagement's
 * pinned ISM release. The client's annex is every table in the evidence with a control-id column
 * (`Control`, `Identifier`, ...); its ids are read as a client may write them (`ism-0974`,
 * `ISM 1173`, `1546`). A control in scope that no annex lists is not covered; a listed control is
 * checked against the pinned release: unknown, rescinded (only an earlier release has it), not
 * applicable to the engagement's classification, or listed at another revision.
 */

/** What FR-43 needs beyond the evidence. */
export interface CoverageInput {
  /** The engagement's pinned ISM release (PRD FR-3). */
  readonly release: IsmSnapshot;
  /** Earlier bundled releases: an id only they have was rescinded, not mistyped. */
  readonly earlier?: readonly IsmSnapshot[];
  /** The engagement's classification. */
  readonly classification: Classification;
  /** The controls in scope for the assessment; the classification's baseline when not given. */
  readonly scope?: readonly IsmId[];
}

const KINDS = [
  "not-covered",
  "unknown-control",
  "rescinded-control",
  "not-applicable",
  "revision-changed",
] as const;
type Kind = (typeof KINDS)[number];

/** Headers of an annex's control-id column and revision column, in lower case. */
const ID_HEADERS = [
  "control",
  "control id",
  "control identifier",
  "identifier",
  "ism control",
  "ism id",
  "ism identifier",
];
const REVISION_HEADERS = ["revision", "control revision", "ism revision"];

/** A control as the annex lists it: its id as written, the file and the revision it gives. */
interface Listing {
  readonly listedAs: string;
  readonly path: string;
  readonly revision?: number;
}

const revisionOf = (cell: string | undefined) =>
  cell !== undefined && /^\d+$/.test(cell) ? Number(cell) : undefined;

/** Every control the annexes list (the first listing of each id) and the annex files. */
function annexListings(documents: readonly RuleDocument[]) {
  const listed = new Map<IsmId, Listing>();
  const annexes = new Set<string>();
  const isAnnex = (headers: readonly string[]) => headers.some((h) => ID_HEADERS.includes(h));
  for (const table of documents.flatMap((document) => textTables(document, isAnnex))) {
    const idColumn = columnOf(table, ID_HEADERS) as number;
    const revisionColumn = columnOf(table, REVISION_HEADERS);
    for (const cells of table.rows) {
      const listedAs = cells[idColumn] ?? "";
      const ismId = normaliseIsmId(listedAs);
      if (ismId === undefined) continue;
      annexes.add(table.path);
      if (listed.has(ismId)) continue;
      const revision = revisionOf(revisionColumn === undefined ? undefined : cells[revisionColumn]);
      listed.set(ismId, { listedAs, path: table.path, ...definedFields({ revision }) });
    }
  }
  return { listed, annexes: [...annexes] };
}

/** The newest earlier release that has `ismId`, if any. */
function rescindedAfter(ismId: IsmId, input: CoverageInput): IsmVersion | undefined {
  const pinned = input.release.manifest.version;
  return (input.earlier ?? [])
    .filter((release) => compareIsmVersions(release.manifest.version, pinned) < 0)
    .filter((release) => release.controls.some((control) => control.ismId === ismId))
    .map((release) => release.manifest.version)
    .sort(compareIsmVersions)
    .at(-1);
}

interface Checked {
  readonly ismId: IsmId;
  readonly inScope: boolean;
  readonly control?: Control | undefined;
  readonly listing?: Listing | undefined;
}

function stateOf(item: Checked, input: CoverageInput): CoverageState {
  const { control, listing } = item;
  if (listing === undefined) return "not-covered";
  if (control === undefined) {
    return rescindedAfter(item.ismId, input) === undefined
      ? "unknown-control"
      : "rescinded-control";
  }
  if (!control.applicability.includes(input.classification)) return "not-applicable";
  if (listing.revision !== undefined && listing.revision !== control.revision) {
    return "revision-changed";
  }
  return item.inScope ? "covered" : "listed-out-of-scope";
}

/** Why a listed control is flagged, by its state. */
function listedDetail(state: Kind, item: Checked, input: CoverageInput): string {
  const pinned = input.release.manifest.version;
  switch (state) {
    case "unknown-control":
      return `Neither the pinned ISM release (${pinned}) nor an earlier bundled one has a control with this id.`;
    case "rescinded-control":
      return `Not in the pinned ISM release (${pinned}); release ${rescindedAfter(item.ismId, input)} has it, so it was rescinded since.`;
    case "not-applicable":
      return `The pinned ISM release (${pinned}) does not apply this control to ${input.classification} systems.`;
    default:
      return `The annex gives revision ${item.listing?.revision}; the pinned ISM release (${pinned}) is at revision ${item.control?.revision}.`;
  }
}

function findingFor(
  state: Kind,
  item: Checked,
  input: CoverageInput,
  annexes: readonly string[],
): FindingDraft<Kind> {
  const { listing } = item;
  if (listing === undefined) {
    return {
      kind: state,
      subject: item.ismId,
      paths: [...annexes],
      quotes: [],
      detail:
        annexes.length === 0
          ? "In scope for the assessment; no control annex was found in the evidence."
          : "In scope for the assessment but absent from the client's annex.",
    };
  }
  return {
    kind: state,
    subject: item.ismId,
    paths: [listing.path],
    quotes: [{ path: listing.path, quote: listing.listedAs }],
    detail: listedDetail(state, item, input),
  };
}

const coverageRow = (item: Checked, state: CoverageState): ControlCoverageRow => ({
  ismId: item.ismId,
  inScope: item.inScope,
  ...definedFields({
    listedAs: item.listing?.listedAs,
    path: item.listing?.path,
    topic: item.control?.topic,
    revision: item.control?.revision,
    listedRevision: item.listing?.revision,
  }),
  state,
});

const isFinding = (state: CoverageState): state is Kind =>
  (KINDS as readonly string[]).includes(state);

const COLUMNS: readonly Column<ControlCoverageRow>[] = [
  { header: "Control", cell: (row) => row.ismId },
  { header: "In scope", cell: (row) => row.inScope },
  { header: "Listed as", cell: (row) => row.listedAs },
  { header: "Annex", cell: (row) => row.path },
  { header: "Topic", cell: (row) => row.topic },
  { header: "ISM revision", cell: (row) => row.revision },
  { header: "Annex revision", cell: (row) => row.listedRevision },
  { header: "State", cell: (row) => row.state },
];

export const controlCoverage = defineRule({
  id: "FR-43",
  version: 1,
  title: "Control coverage",
  kinds: KINDS,
  columns: COLUMNS,
  evaluate: ({ documents, coverage: input }) => {
    if (input === undefined) {
      return err(
        aaError(
          "USER_INVALID_ARGUMENT",
          "The coverage check needs the pinned ISM release and the engagement's classification",
        ),
      );
    }
    const controls = new Map(input.release.controls.map((control) => [control.ismId, control]));
    const scope = new Set(
      input.scope ?? controlsFor(input.release, input.classification).map((c) => c.ismId),
    );
    const sorted = [...documents].sort((a, b) => inOrder(a.file.originalPath, b.file.originalPath));
    const { listed, annexes } = annexListings(sorted);
    const rows: ControlCoverageRow[] = [];
    const findings: FindingDraft<Kind>[] = [];
    for (const ismId of [...new Set([...scope, ...listed.keys()])].sort(inOrder)) {
      const item = {
        ismId,
        inScope: scope.has(ismId),
        control: controls.get(ismId),
        listing: listed.get(ismId),
      };
      const state = stateOf(item, input);
      rows.push(coverageRow(item, state));
      if (isFinding(state)) findings.push(findingFor(state, item, input, annexes));
    }
    return ok({ rows, findings });
  },
});
