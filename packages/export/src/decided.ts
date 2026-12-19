import { currentScope, type IsmSource, inScope, listControls } from "@aa/controls";
import {
  aaError,
  type Classification,
  type Control,
  type ControlDetails,
  currentDecisions,
  currentDetails,
  type DecidedOutcome,
  type Decision,
  decidedOutcome,
  type EngagementId,
  type EvidenceFile,
  type EvidenceFileId,
  type EvidenceLocation,
  type EvidenceQuality,
  err,
  highestClassification,
  type IsmId,
  type IsmVersion,
  ok,
  type Proposal,
  type Result,
  type ScopeMark,
} from "@aa/core";
import {
  CHUNKS_TABLE,
  CONTROL_DETAILS_TABLE,
  DECISIONS_TABLE,
  ENGAGEMENT_TABLE,
  type EngagementStore,
  EVIDENCE_FILES_TABLE,
  PROPOSALS_TABLE,
  SCOPE_MARKS_TABLE,
} from "@aa/store";

/**
 * What the deliverables rest on (P6-T1, P6-T2; principle P4): each control in scope that an
 * assessor decided, with its current decision, the outcome it sets and the evidence it cites.
 * A proposal alone never makes a row: its outcome is not read, only the decision's; the details
 * shown beside it are the assessor's too (#172, #173). The controls
 * matrix and the report drafts both read these, so what counts as decided is defined once, here.
 */

/** One cited piece of evidence: where it is, which file, and that file's classification. */
export interface EvidenceReference extends EvidenceLocation {
  readonly fileId: EvidenceFileId;
  readonly sha256: string;
  readonly label: Classification;
}

/** One decided control. */
export interface DecidedControl {
  readonly control: Control;
  readonly decision: Decision;
  /** The outcome the decision sets: the only outcome an export shows. */
  readonly outcome: DecidedOutcome;
  /** The accepted proposal's grade; an edit or a reject sets none, so none is shown. */
  readonly evidenceQuality?: EvidenceQuality | undefined;
  /** The assessor's reason; for an accept with none, the proposal's justification they accepted. */
  readonly justification?: string | undefined;
  /** The verified citations of the proposal accepted or edited; a reject cites nothing. */
  readonly evidence: readonly EvidenceReference[];
  /** The assessor's current details on the control (#172, #173), if they recorded any. */
  readonly details?: ControlDetails | undefined;
}

/** The engagement's decided controls, by ISM id, and what is still to decide. */
export interface DecidedControls {
  readonly engagementId: EngagementId;
  readonly ismVersion: IsmVersion;
  readonly classification: Classification;
  readonly rows: readonly DecidedControl[];
  /** Controls in scope with no decision yet, by ISM id: never a row. */
  readonly undecided: readonly IsmId[];
  /** The assessor's marks that put a control of the baseline out of scope (FR-4), by ISM id. */
  readonly outOfScope: readonly ScopeMark[];
  /** The highest classification of the engagement and every file cited (SR-12). */
  readonly label: Classification;
}

type FileFacts = Pick<EvidenceFile, "id" | "originalPath" | "sha256" | "label">;

const NO_ENGAGEMENT = aaError("SECURITY_TAMPER_DETECTED", "The engagement's own record is missing");
const NO_PROPOSAL = aaError(
  "SECURITY_TAMPER_DETECTED",
  "A decision names a proposal, chunk or file that is not in the engagement",
);

/** The proposal a decision acted on, when it accepted or edited one. */
async function proposalOf(
  store: EngagementStore,
  decision: Decision,
): Promise<Result<Proposal | undefined>> {
  if (decision.proposalId === undefined || decision.action === "reject") return ok(undefined);
  const proposal = await store.get(PROPOSALS_TABLE, decision.proposalId);
  if (!proposal.ok) return proposal;
  return proposal.value === null ? err(NO_PROPOSAL) : ok(proposal.value);
}

/** Where each of the proposal's verified citations is, each chunk once, in citation order. */
async function referencesOf(
  store: EngagementStore,
  files: ReadonlyMap<EvidenceFileId, FileFacts>,
  proposal: Proposal | undefined,
): Promise<Result<EvidenceReference[]>> {
  const chunkIds = [...new Set(proposal?.citations.map((span) => span.chunkId))];
  const references: EvidenceReference[] = [];
  for (const chunkId of chunkIds) {
    const chunk = await store.get(CHUNKS_TABLE, chunkId);
    if (!chunk.ok) return chunk;
    const file = chunk.value === null ? undefined : files.get(chunk.value.fileId);
    if (chunk.value === null || file === undefined) return err(NO_PROPOSAL);
    const { entryPath, page, lineStart, lineEnd, cellRange } = chunk.value;
    references.push({
      path: file.originalPath,
      ...(entryPath === undefined ? {} : { entryPath }),
      ...(page === undefined ? {} : { page }),
      ...(lineStart === undefined ? {} : { lineStart }),
      ...(lineEnd === undefined ? {} : { lineEnd }),
      ...(cellRange === undefined ? {} : { cellRange }),
      fileId: file.id,
      sha256: file.sha256,
      label: file.label,
    });
  }
  return ok(references);
}

async function decidedControl(
  store: EngagementStore,
  files: ReadonlyMap<EvidenceFileId, FileFacts>,
  control: Control,
  decision: Decision,
  details: ControlDetails | undefined,
): Promise<Result<DecidedControl>> {
  const proposal = await proposalOf(store, decision);
  if (!proposal.ok) return proposal;
  const evidence = await referencesOf(store, files, proposal.value);
  if (!evidence.ok) return evidence;
  const accepted = decision.action === "accept" ? proposal.value : undefined;
  return ok({
    control,
    decision,
    outcome: decidedOutcome(decision),
    evidenceQuality: accepted?.evidenceQuality,
    justification: decision.rationale ?? accepted?.rationale,
    evidence: evidence.value,
    details,
  });
}

/**
 * The decided controls of the open engagement: its baseline of its pinned ISM release, less the
 * controls marked out of scope (FR-4), each with its current decision (FR-31). A decision on a
 * control out of scope is left out; a control with no decision is listed in `undecided`.
 */
export async function loadDecidedControls(
  store: EngagementStore,
  source: IsmSource,
): Promise<Result<DecidedControls>> {
  const engagement = await store.get(ENGAGEMENT_TABLE, store.engagementId);
  if (!engagement.ok) return engagement;
  if (engagement.value === null) return err(NO_ENGAGEMENT);
  const { classification, ismVersion } = engagement.value;
  const baseline = listControls(source, { classification, pinned: ismVersion });
  if (!baseline.ok) return baseline;
  const marks = await store.list(SCOPE_MARKS_TABLE);
  if (!marks.ok) return marks;
  const decisions = await store.list(DECISIONS_TABLE);
  if (!decisions.ok) return decisions;
  const details = await store.list(CONTROL_DETAILS_TABLE);
  if (!details.ok) return details;
  const detailsOf = new Map(currentDetails(details.value).map((d) => [d.ismId, d]));
  const fields = ["id", "originalPath", "sha256", "label"] as const;
  const files = await store.listFields(EVIDENCE_FILES_TABLE, fields);
  if (!files.ok) return files;
  const byFile = new Map(files.value.map((file) => [file.id, file]));
  const current = new Map(currentDecisions(decisions.value).map((d) => [d.ismId, d]));
  const rows: DecidedControl[] = [];
  const undecided: IsmId[] = [];
  for (const control of inScope(baseline.value.controls, marks.value)) {
    const decision = current.get(control.ismId);
    if (decision === undefined) {
      undecided.push(control.ismId);
      continue;
    }
    const row = await decidedControl(
      store,
      byFile,
      control,
      decision,
      detailsOf.get(control.ismId),
    );
    if (!row.ok) return row;
    rows.push(row.value);
  }
  const cited = rows.flatMap((row) => row.evidence.map((reference) => reference.label));
  return ok({
    engagementId: store.engagementId,
    ismVersion,
    classification,
    rows,
    undecided,
    outOfScope: currentScope(marks.value).filter((mark) => !mark.inScope),
    label: highestClassification(classification, cited),
  });
}
