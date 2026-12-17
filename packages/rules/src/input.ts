import type {
  Chunk,
  ConfirmedColumnMapping,
  EvidenceFile,
  InterviewQuestion,
  JustificationInput,
  LintRuleSet,
  RfiLogInput,
  RuleSetting,
} from "@aa/core";
import type { CoverageInput } from "#src/rules/control-coverage.ts";
import type { DocumentSetInput } from "#src/rules/document-set.ts";

/**
 * What the rules read: the engagement's evidence, decrypted in memory only (BUILD-SPEC,
 * Architecture, boundary 3). `loadRuleInput` reads it from an unlocked store; tests build it
 * directly. A rule that needs more (the assessment date, the pinned ISM release, the client's
 * control spreadsheet) adds an optional field here and to `loadRuleInput` where it comes from the
 * store.
 */
export interface RuleInput {
  /** Every evidence file with its text, in the order ingest stored them. */
  readonly documents: readonly RuleDocument[];
  /** FR-41: the assessment date and the assessor's expected-documents list. */
  readonly documentSet?: DocumentSetInput;
  /** FR-43: the pinned ISM release, the classification and the controls in scope. */
  readonly coverage?: CoverageInput;
  /** FR-42: the column mappings the assessor confirmed, one per control spreadsheet. */
  readonly columnMappings?: readonly ConfirmedColumnMapping[];
  /** The firm's matrix lint rule set (FR-48), from its configuration; the built-in checks alone if absent. */
  readonly lintRules?: LintRuleSet;
  /** FR-45: the requests for information raised so far, and the day of the chase list. */
  readonly rfiLog?: RfiLogInput | undefined;
  /** FR-46: the open questions for interviews, by role, from gaps and the agent's proposals. */
  readonly interviews?: readonly InterviewQuestion[] | undefined;
  /** FR-47: the controls whose justification is worded in the firm's house style. */
  readonly justifications?: JustificationInput | undefined;
}

/** The settings part of the input; it fails to compile if a `RuleSetting` is not a field above. */
export type RuleSettingsInput = Pick<RuleInput, RuleSetting>;

/** One evidence file and its chunks, in order. */
export interface RuleDocument {
  readonly file: EvidenceFile;
  readonly chunks: readonly Chunk[];
}

/**
 * The lines of the file's own text (not of files inside an archive or email), as written, with
 * leading tabs (a table row's empty first cells) kept. Neighbouring chunks overlap, so a line
 * near a chunk boundary can come twice: use the first match, or de-duplicate, when it matters.
 */
export function ownRawLines(document: RuleDocument): string[] {
  return document.chunks
    .filter((chunk) => chunk.entryPath === undefined)
    .flatMap((chunk) => chunk.text.split("\n"));
}

/** `ownRawLines`, trimmed, blank lines dropped. */
export function ownLines(document: RuleDocument): string[] {
  return ownRawLines(document)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}
