import type {
  Chunk,
  EvidenceFile,
  InterviewQuestion,
  JustificationInput,
  RfiLogInput,
} from "@aa/core";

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
  /** FR-45: the requests for information raised so far, and the day of the chase list. */
  readonly rfiLog?: RfiLogInput | undefined;
  /** FR-46: the open questions for interviews, by role, from gaps and the agent's proposals. */
  readonly interviews?: readonly InterviewQuestion[] | undefined;
  /** FR-47: the controls whose justification is worded in the firm's house style. */
  readonly justifications?: JustificationInput | undefined;
}

/** One evidence file and its chunks, in order. */
export interface RuleDocument {
  readonly file: EvidenceFile;
  readonly chunks: readonly Chunk[];
}

/**
 * The lines of the file's own text (not of files inside an archive or email), trimmed, blank
 * lines dropped. Neighbouring chunks overlap, so a line near a chunk boundary can come twice: use
 * the first match, or de-duplicate, when it matters.
 */
export function ownLines(document: RuleDocument): string[] {
  return document.chunks
    .filter((chunk) => chunk.entryPath === undefined)
    .flatMap((chunk) => chunk.text.split("\n"))
    .map((line) => line.trim())
    .filter((line) => line !== "");
}
