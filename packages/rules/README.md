# @aa/rules

The deterministic checks of the repetitive work, PRD FR-40 to FR-50. Every rule runs without a
model (principle P5) and with no model configured; tests run them with the model client stubbed to
throw.

## Pieces

| File | What it holds |
|---|---|
| `src/input.ts` | `RuleInput`: the evidence files and their chunks, decrypted in memory. `ownLines(document)` gives a file's own text as trimmed lines. |
| `src/load.ts` | `loadRuleInput(store)`: the `RuleInput` of an unlocked engagement. |
| `src/rule.ts` | `defineRule(spec)` and the types around it: `Rule`, `RuleOutput` (the typed result), `Column`, `Table`. |
| `src/metadata.ts` | `documentMetadata(document)`: a document's front-page facts (id, version, status, dates, owner, title, draft mark). Reuse it; do not parse front pages again. |
| `src/run.ts` | FR-50: `runRules` and `runTask`. A task runs every rule first, then its model step (if any) with the rule outputs; its engine record lists which engine made each part. |
| `src/views/` | `toMarkdown(outputs)` and `toXlsx(outputs)`: the two views every rule gets for free. |
| `src/rules/` | One file per rule, and `RULES`, the list `runTask` is given. |

The schemas a rule reports in live in `@aa/core` (`schemas/rules.ts`): `RuleFinding`,
`EngineRecord`, `EvidenceRegisterRow`, `EngineLogRow`. A rule's finding has the shape of the pack's
finding labels (`RuleFindingLabel`), so a golden test compares the two directly.

## How to add a rule

1. **Schema first.** If the rule's rows need a new shape, add a zod schema for one row to
   `packages/core/src/schemas/rules.ts` (as `EvidenceRegisterRow`). If the pack's labels should
   score its findings, add its finding kinds to `RULE_FINDING_KINDS` in
   `packages/core/src/schemas/eval-labels.ts` (and the labels to `packages/eval/fixtures/labels`).
2. **Input.** If the rule needs more than the evidence (the assessment date, the pinned ISM
   release, a control spreadsheet), add an optional field to `RuleInput` in `src/input.ts`, and fill
   it in `loadRuleInput` when it comes from the store.
3. **One file.** Write `src/rules/<name>.ts` with one `defineRule` call:

   ```ts
   export const documentCurrency = defineRule({
     id: "FR-41",
     version: 1, // bump whenever a change could change the output
     title: "Document currency",
     kinds: ["missing-document", "review-overdue"] as const,
     columns: [{ header: "Document ID", cell: (row: CurrencyRow) => row.documentId }],
     evaluate: (input) => ok({ rows, findings }),
   });
   ```

   `evaluate` reads only `input` (no model, no network, no disk), returns `Result`, and may be
   async. Findings leave out `ruleId`; `defineRule` adds it and the engine record. Keep each file
   under 500 lines; split helpers into their own modules under `src/`.
4. **Register it.** Add it to `RULES` in `src/rules/index.ts`, in requirement order, and export it
   from `src/index.ts` if other packages use it on its own.
5. **Tests.** Unit tests in `packages/rules/test/` (build documents with `test/support.ts`), and a
   golden test in `packages/eval/test/rules/` that ingests the synthetic pack
   (`ingestPack()` in `pack-engagement.ts`) and compares the rule's findings with the labelled
   ones. `@aa/rules` may not import `@aa/eval`, so golden tests live there.

## Rules here

| Rule | File | Finds |
|---|---|---|
| FR-40 Evidence register | `src/rules/evidence-register.ts` | one row per file with its front-page facts and protective marking; `duplicate` (byte-for-byte, or the same text in another file) and `draft` findings |
| FR-48 Matrix lint | `src/rules/matrix-lint.ts` | in every controls matrix in the evidence: `no-justification`, `effective-on-poor-evidence`, `inconsistent-term`, `copied-justification`, `malformed-id`, then the firm's own checks; each a row with its severity, and `lintErrors(output)` counts the errors that block `aa seal` |
| FR-49 Documents reviewed | `src/rules/documents-reviewed.ts` | the report's appendix: one row per file with title, id, version, approval date, marking and SHA-256 |
| FR-49 Redaction check | `src/rules/redaction-check.ts` | `secret` and `personal-information` in any file's text, one finding per file and kind, named by its ticket or document id |
| FR-50 Engine record | `src/run.ts` | which engine produced each step of a task, and how it ended |

### Shared pieces

| File | What it holds |
|---|---|
| `src/sheet.ts` | `sheetRows(document)`: a spreadsheet's rows as cells, each row once (the chunk overlap taken off). |
| `src/matrix.ts` | `matrixRows(documents)`: every controls-matrix row in the evidence, by its header in any layout; `ismIdOf(text)` reads `ism-0974`, `ISM 1173` or `1546` as an ISM id. |
| `src/lint-checks.ts` | The built-in lint checks and the firm's (`LintRuleSet` in `@aa/core`, given as `RuleInput.lintRules`): a firm can change a built-in check's severity or switch it off, and add checks that test one column against a pattern, for rows of given outcomes. |
| `src/sensitive.ts` | `findSensitive(text)`: the redaction check's detectors, for the export to run on the quotes it writes as well. |
| `src/order.ts` | `inOrder` and `inPathOrder`: the one order every rule lists files in. |

## Data handling

Rule input and output are client text. They stay in memory; the views return a string or bytes and
never write a file (an export writes them, encrypted, through `@aa/store`). Nothing here logs.
