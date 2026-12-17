# @aa/rules

The deterministic checks of the repetitive work, PRD FR-40 to FR-50. Every rule runs without a
model (principle P5) and with no model configured; tests run them with the model client stubbed to
throw.

## Pieces

| File | What it holds |
|---|---|
| `src/input.ts` | `RuleInput`: the evidence files and their chunks, decrypted in memory, and each rule's settings (`documentSet`, `coverage`, `columnMappings`, `rfiLog`, `interviews`, `justifications`, `lintRules`). `ownLines(document)` gives a file's own text as trimmed lines; `ownRawLines` as written. |
| `src/load.ts` | `loadRuleInput(store, context)`: the `RuleInput` of an unlocked engagement, with its stored settings and RFI log. |
| `src/settings.ts` | The rule settings (`RuleSettings` in `@aa/core`, one encrypted row in `rule_settings`) and the RFI log (`rfis`), stored through `@aa/store`: `loadSettings`, `saveSettings`, `loadRfis`, and `settingsInput`, which turns them and the `RuleContext` (pinned release, chase-list day) into the rules' settings. A setting not stored is left out of the input. |
| `src/rule.ts` | `defineRule(spec)` and the types around it: `Rule`, `RuleOutput` (the typed result), `Column`, `Table`. A rule that `needs` a setting is **skipped** when the input lacks it: no rows, no findings, `skippedFor` naming the setting, `skipped` in the engine record and a line in both views (owner decision 2026-12-16), never a failure of the task. `evaluate` also gets the outputs of the rules before it in the task (`EarlierOutputs`). |
| `src/metadata.ts` | `documentMetadata(document)`: a document's front-page facts (id, version, status, dates, owner, title, draft mark); `frontLine(document, field)` the line that states one, for a quote. Reuse them; do not parse front pages again. |
| `src/own-text.ts` | `pagedRawLines(document)`: a file's own lines as written, with their page, each once (the lines neighbouring chunks share are dropped); `pagedLines` the same trimmed; `isTabular(document)`. |
| `src/text-tables.ts` | `textTables(document, isHeader)`: the tab-separated tables (spreadsheet and CSV rows) in a file's text, found by their header, one per sheet at most; `columnOf` finds a column by its header names. |
| `src/control-columns.ts` | The one reader of control sheets (annexes and matrices): `proposeColumnMapping(headers)` and `controlIdColumn(headers)` from the known headers, `controlRows(document, input)` each row's cells by field (the assessor's confirmed mapping first) with its id through `normaliseIsmId` (`@aa/core`). |
| `src/order.ts` | `inOrder` (code-unit order), `inPathOrder` (the one order every rule lists files in), `originalFirst` (of two copies, the shorter path) and `distinctSorted`. |
| `src/text.ts` | `evenText` (case and white space evened out), for telling whether two texts say the same. |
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
   release, a control spreadsheet), add an optional field to `RuleInput` in `src/input.ts` and to
   `RuleSetting` in `@aa/core`, store it in `RuleSettings` and fill it in `settingsInput`
   (`src/settings.ts`). Give the rule `needs: "<field>"` if it cannot run without it, so it is
   skipped, and the field reaches `evaluate` as defined.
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
| FR-41 Document set and currency | `src/rules/document-set.ts` | given the assessment date and the expected-documents list (`input.documentSet`): one row per expected or found document id (the copy in force: latest approval) and per certificate in an inventory; `missing-document`, `review-overdue` (next review before the assessment date, quoting its line) and `certificate-expired` findings |
| FR-42 Client control matrix | `src/rules/control-matrix.ts` | the client's control spreadsheet, in its own columns, as one row per control with its ISM id (`control-columns.ts` proposes the column mapping; `RuleInput.columnMappings` holds the assessor's confirmed one); `id-normalised` findings |
| FR-43 Control coverage | `src/rules/control-coverage.ts` | given the pinned ISM release, earlier releases, the classification and the scope (`input.coverage`; scope defaults to the classification's baseline): one row per control in scope or listed in an annex (a table with a control-id column; ids read as clients write them); `not-covered`, `unknown-control`, `rescinded-control`, `not-applicable` and `revision-changed` findings |
| FR-44 Cross-references | `src/rules/cross-references.ts` | every "document X, section Y" followed to its section (`references.ts`), quoting what it says; `reference-missing` and `reference-unsupported` findings |
| FR-45 RFI log | `src/rules/rfi-log.ts` | every request in `input.rfiLog`, numbered RFI-001 on in the order raised, with status, controls and days open; the chase list as `overdue-rfi` and `open-rfi` findings |
| FR-45 Gap requests | `src/rules/gap-requests.ts` | not in `RULES`: run after them (`aa gaps --rules-only`), it drafts one request for information from each gap the earlier outputs found (`missing-document`, `review-overdue`, `certificate-expired`, `not-covered`, `reference-missing`, `reference-unsupported`), linked to the controls it would resolve (the control named, or those whose FR-42 rows cite the document) and ranked by how many |
| FR-46 Interview packs | `src/rules/interview-packs.ts` | `input.interviews` grouped by role, the same question merged across controls, numbered `pack.question`, with what to bring |
| FR-47 Justification wording | `src/rules/justification-wording.ts` | each request in `input.justifications` worded from the firm's house-style template for its outcome (or `DEFAULT_HOUSE_STYLE`); `missing-value` findings for unfilled placeholders |
| FR-48 Matrix lint | `src/rules/matrix-lint.ts` | in every controls matrix in the evidence (a control sheet with an outcome column, read through `controlRows`): `no-justification`, `effective-on-poor-evidence`, `inconsistent-term`, `copied-justification`, `malformed-id`, then the firm's own checks; each a row with its severity, and `lintErrors(output)` counts the errors that block `aa seal` |
| FR-49 Documents reviewed | `src/rules/documents-reviewed.ts` | the report's appendix: one row per file with title, id, version, approval date, marking and SHA-256 |
| FR-49 Redaction check | `src/rules/redaction-check.ts` | `secret` and `personal-information` in any file's text, one finding per file and kind, named by its ticket or document id |
| FR-50 Engine record | `src/run.ts` | which engine produced each step of a task, and how it ended |

### Shared pieces

| File | What it holds |
|---|---|
| `src/lint-checks.ts` | The built-in lint checks and the firm's (`LintRuleSet` in `@aa/core`, given as `RuleInput.lintRules`): a firm can change a built-in check's severity or switch it off, and add checks that test one field of the control sheet (`ControlColumn`) against a pattern, for rows of given outcomes. |
| `src/sensitive.ts` | `findSensitive(text)`: the redaction check's detectors, for the export to run on the quotes it writes as well. |

## Data handling

Rule input and output are client text. They stay in memory; the views return a string or bytes and
never write a file. The CLI writes them only where the user points `--out` (`aa gaps`, `aa rfi`,
`aa lint`). Settings and RFIs are stored encrypted through `@aa/store`. Nothing here logs.
