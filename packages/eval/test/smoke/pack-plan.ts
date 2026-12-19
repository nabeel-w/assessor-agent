import {
  type CitationClaim,
  type ControlLabel,
  type IsmId,
  ok,
  type ProposalDraft,
  type RuleFindingKind,
  systemClock,
} from "@aa/core";
import { findQuote, storeEvidence } from "@aa/guards";
import { RULES, runRules } from "@aa/rules";
import { type EvalRunPlan, proposeControl } from "#src/index.ts";
import { type PackRun, packPath } from "../rules/pack-engagement.ts";
import { type StubAnswer, stubModel, stubPrompt } from "./stub-model.ts";

/**
 * The evaluation run of the smoke subset and of the nightly full suite: the ingested synthetic
 * pack, the real rules for the findings, and the stub model with the real guards for the controls.
 *
 * The stub answers each control with its label: the labelled outcome and quality, and a citation
 * of the stored chunk each labelled quote is in. Quotes it cannot find in any chunk (text in
 * screenshots, which the in-process ingest does not read) are not cited. Every fourth control gets
 * a faulty first draft (a made-up chunk id, or an outcome outside the vocabulary) that the guards
 * catch and the retry fixes, and the last control keeps its made-up citation on both tries, so it
 * is left for the assessor. The metrics of this run are therefore known in advance.
 */

const MADE_UP: CitationClaim = { chunkId: "no-such-chunk", quote: "A quote of nothing stored." };

/** Where each labelled quote is stored: the first chunk of its file that holds it. */
function citationsOf(label: ControlLabel, pack: PackRun): CitationClaim[] {
  return label.evidence.flatMap(({ path, quote }) => {
    const chunk = pack.input.documents
      .filter((document) => packPath(document.file.originalPath) === path)
      .flatMap((document) => document.chunks)
      .find((stored) => findQuote(stored.text, quote) !== null);
    return chunk === undefined ? [] : [{ chunkId: chunk.id, quote }];
  });
}

const labelledDraft = (label: ControlLabel, pack: PackRun): ProposalDraft => ({
  outcome: label.outcome,
  evidenceQuality: label.quality ?? "Poor",
  rationale: label.rationale,
  citations: citationsOf(label, pack),
});

const withMadeUpCitation = (draft: ProposalDraft): ProposalDraft => ({
  ...draft,
  citations: [...draft.citations, MADE_UP],
});

/** The stub's answer for the control at `index` of `scope` (see the file comment). */
function answerOf(label: ControlLabel, index: number, scope: readonly IsmId[], pack: PackRun) {
  const draft = labelledDraft(label, pack);
  if (index === scope.length - 1) return { draft: withMadeUpCitation(draft) };
  if (index % 4 !== 1) return { draft };
  const firstDraft =
    index % 8 === 1 ? withMadeUpCitation(draft) : { ...draft, outcome: "Mostly effective" };
  return { draft, firstDraft };
}

export function stubAnswers(pack: PackRun, scope: readonly IsmId[]): Map<IsmId, StubAnswer> {
  const labels = new Map(pack.labels.controls.map((label) => [label.ismId, label]));
  return new Map(
    scope.flatMap((ismId, index) => {
      const label = labels.get(ismId);
      return label === undefined ? [] : [[ismId, answerOf(label, index, scope, pack)] as const];
    }),
  );
}

/** The run plan over `ids`; `subset` records them as the run's control scope. */
export function stubRunPlan(pack: PackRun, ids: readonly IsmId[], subset: boolean): EvalRunPlan {
  const files = new Map(pack.input.documents.map((d) => [d.file.id, d.file.originalPath]));
  const chunkFiles = new Map(
    pack.input.documents.flatMap((d) =>
      d.chunks.map((chunk) => [chunk.id as string, chunk.fileId]),
    ),
  );
  const pathOf = (chunkId: string) => {
    const fileId = chunkFiles.get(chunkId);
    const stored = fileId === undefined ? undefined : files.get(fileId);
    return stored === undefined ? undefined : packPath(stored);
  };
  const topics = new Map(pack.labels.controls.map((label) => [label.ismId, label.topic]));
  const step = {
    llm: stubModel(stubAnswers(pack, ids)),
    // The smoke plan checks citations and spans, not the evidence-quality caps: no kinds.
    evidence: storeEvidence(pack.store, new Map()),
    pathOf,
  };
  return {
    info: {
      label: subset ? "smoke (stub model)" : "full suite (stub model)",
      provider: "llama-cpp",
      model: "stub",
      serverVersion: null,
      promptVersions: { propose: "stub@1" },
      startedAt: systemClock.now().toString(),
    },
    controls: {
      ids,
      assess: (ismId) => proposeControl(step, ismId, stubPrompt(ismId, topics.get(ismId) ?? "")),
    },
    ...(subset ? { controlScope: ids } : {}),
    findings: async () => {
      const outputs = await runRules(RULES, pack.input);
      if (!outputs.ok) return outputs;
      return ok(
        outputs.value.flatMap((output) =>
          output.findings.map(({ ruleId, kind, subject }) => ({
            ruleId,
            // A rule's finding kind is free text; `runEval` checks it is a labelled kind.
            kind: kind as RuleFindingKind,
            subject: packPath(subject),
          })),
        ),
      );
    },
  };
}
