import { auditedEngagement, unwrap } from "@aa/audit/testing";
import { fixtureSource } from "@aa/controls/testing";
import {
  type Chunk,
  type ControlDetails,
  ControlDetailsId,
  type Decision,
  DecisionId,
  type EvidenceFile,
  fixedClock,
  PromptVersion,
  type Proposal,
  ProposalId,
} from "@aa/core";
import { sha256Of } from "@aa/crypto";
import {
  CHUNKS_TABLE,
  CONTROL_DETAILS_TABLE,
  DECISIONS_TABLE,
  ENGAGEMENT_TABLE,
  EVIDENCE_FILES_TABLE,
  PROPOSALS_TABLE,
} from "@aa/store";
import { chunkRecord, engagementRecord, evidenceRecord } from "@aa/store/testing";

/**
 * A synthetic engagement (guardrail 6) on the controls fixture's release 2000.01 at OS, whose
 * baseline is ISM-9001, ISM-9002, ISM-9003 and ISM-9007. Every client-derived text carries
 * `CANARY`, for the scan of the engagement folder.
 *
 *   ISM-9001  accepted: the proposal's outcome, grade, justification and citations
 *   ISM-9002  edited by the assessor (outcome changed), with the proposal's citations
 *   ISM-9003  only a proposal, never decided: must never be a row
 *   ISM-9007  rejected with the assessor's reason, citing nothing; decided twice, newest counts
 *
 * The assessor's control details (#172, #173) cover every responsibility and method: ISM-9001
 * shared with a provider, examined and tested (an older record of it must not show); ISM-9002
 * the organisation's, interviewed, with a remediation due; ISM-9007 the provider's, with a
 * remediation and no date. ISM-9003 has details but no decision, so they never show.
 */

export const CANARY = "Canaryp6t1matrix";
export const EXPORTED_AT = "2026-12-17T03:04:05Z";
export const source = fixtureSource("2000.01");
export const clock = fixedClock(EXPORTED_AT);

/** Each file's content, stored as its encrypted copy so the engagement can be sealed. */
const CONTENT = new TextEncoder().encode(`${CANARY} evidence text.`);

const file = (path: string, label: EvidenceFile["label"]): EvidenceFile => ({
  ...evidenceRecord(path),
  sha256: sha256Of(CONTENT).toHex(),
  sizeBytes: CONTENT.byteLength,
  label,
});
const chunk = (fileId: EvidenceFile["id"], over: Partial<Chunk>): Chunk => {
  const { page: _page, lineStart: _start, lineEnd: _end, ...base } = chunkRecord(fileId, CANARY);
  return { ...base, ...over };
};
const span = (of: Chunk) => ({ chunkId: of.id, start: 0, end: CANARY.length, quote: CANARY });

const proposal = (ismId: string, over: Partial<Proposal>): Proposal => ({
  id: ProposalId.generate(),
  ismId,
  status: "proposed",
  outcome: "Effective",
  evidenceQuality: "Good",
  rationale: `${CANARY}: the model's justification for ${ismId}.`,
  citations: [],
  guards: [],
  tools: [],
  memoryItemIds: [],
  model: "synthetic-model",
  promptVersion: PromptVersion.parse("propose@1"),
  createdAt: "2026-12-16T09:00:00Z",
  ...over,
});

const decision = (p: Proposal | undefined, over: Partial<Decision>): Decision =>
  ({
    id: DecisionId.generate(),
    ...(p === undefined ? {} : { proposalId: p.id }),
    ismId: p?.ismId ?? "ISM-9007",
    action: "accept",
    outcome: p?.outcome ?? "Not assessed",
    assessor: "Synthetic Assessor",
    at: "2026-12-17T01:00:00Z",
    ...over,
  }) as Decision;

const details = (ismId: string, over: Partial<ControlDetails>): ControlDetails => ({
  id: ControlDetailsId.generate(),
  ismId,
  methods: [],
  assessor: "Synthetic Assessor",
  at: "2026-12-17T02:00:00Z",
  ...over,
});

/** The assessor's details: the newest record per control counts. */
const DETAILS: readonly ControlDetails[] = [
  details("ISM-9001", { implementation: "First draft", at: "2026-12-17T01:30:00Z" }),
  details("ISM-9001", {
    implementation: `${CANARY}: MFA on every remote login, enforced by the identity provider.`,
    responsibility: "Shared",
    provider: "Synthetic Cloud",
    methods: ["Examine", "Test"],
  }),
  details("ISM-9002", {
    responsibility: "Organisation",
    methods: ["Interview"],
    remediation: `${CANARY}: patch within the policy's two weeks.`,
    remediationDue: "2027-03-31",
  }),
  details("ISM-9003", { implementation: `${CANARY}: never decided, never shown.` }),
  details("ISM-9007", {
    responsibility: "Provider",
    provider: "Synthetic Cloud",
    remediation: "Export the production firewall's rules.",
  }),
];

/** The engagement, its store and log, and the records it holds. */
export async function decidedEngagement(options: { decideAll?: boolean } = {}) {
  const audited = await auditedEngagement(1);
  const { store } = audited;
  const engagement = {
    ...engagementRecord(`${CANARY} Pty Ltd`, audited.engagementId),
    classification: "OS" as const,
    ismVersion: "2000.01",
  };
  const policy = file(`policies/${CANARY}-patching.pdf`, "OS");
  const config = file("exports/firewall.xlsx", "P");
  const onPage = chunk(policy.id, { page: 3, lineStart: 10, lineEnd: 12 });
  const inCells = chunk(config.id, { page: 1, cellRange: "A1:C4" });
  const accepted = proposal("ISM-9001", { citations: [span(onPage), span(inCells)] });
  const edited = proposal("ISM-9002", { outcome: "Effective", citations: [span(onPage)] });
  const pending = proposal("ISM-9003", { outcome: "Effective", citations: [span(inCells)] });
  const rejected = proposal("ISM-9007", { outcome: "Effective", citations: [span(inCells)] });
  const decisions = [
    decision(accepted, {}),
    decision(edited, {
      action: "edit",
      outcome: "Not implemented",
      rationale: `${CANARY}: patches lag the policy by months.`,
      at: "2026-12-17T01:10:00Z",
    }),
    decision(rejected, {
      action: "reject",
      outcome: "Not assessed",
      rationale: "First thought: out of time.",
    }),
    decision(rejected, {
      action: "reject",
      outcome: "No visibility",
      rationale: `${CANARY}: the export is not the production firewall.`,
      at: "2026-12-17T01:20:00Z",
    }),
  ];
  if (options.decideAll === true) {
    decisions.push(decision(pending, { action: "edit", outcome: "Effective", at: EXPORTED_AT }));
  }
  unwrap(await store.insert(ENGAGEMENT_TABLE, engagement));
  for (const each of [policy, config]) {
    const copy = (async function* () {
      yield CONTENT;
    })();
    unwrap(await store.writeEvidence(each.blobId, copy));
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, each));
  }
  for (const each of [onPage, inCells]) unwrap(await store.insert(CHUNKS_TABLE, each));
  for (const each of [accepted, edited, pending, rejected]) {
    unwrap(await store.insert(PROPOSALS_TABLE, each));
  }
  for (const each of decisions) unwrap(await store.insert(DECISIONS_TABLE, each));
  for (const each of DETAILS) unwrap(await store.insert(CONTROL_DETAILS_TABLE, each));
  return { ...audited, decisions, proposals: { accepted, edited, pending, rejected } };
}
