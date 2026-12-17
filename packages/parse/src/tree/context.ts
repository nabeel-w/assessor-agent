import type { EntryStatus, MediaType, ParsedSegment, Result } from "@aa/core";
import type { ExpansionBudget } from "#src/tree/budget.ts";

/** One file a container found and read: its name there, its bytes and the type it claimed. */
export interface ChildFile {
  /** The name as the container gives it, untrusted; undefined if it could not be decoded. */
  readonly name: string | undefined;
  readonly bytes: Uint8Array;
  readonly declaredMediaType?: MediaType | undefined;
}

/** What a container parser may do with the files inside it. */
export interface ContainerContext {
  readonly budget: ExpansionBudget;
  /**
   * Sniffs, parses and records one file inside, with everything inside it in turn. A file whose
   * name is unsafe or undecodable is read all the same, recorded under `entry-N` with its name
   * withheld. Returns an error only when a hard limit breaks, which ends the whole parse; a child
   * that fails otherwise is recorded as failed.
   */
  addChild(child: ChildFile): Promise<Result<void>>;
  /** Records a file inside that is not read, under `entry-N` if its name is withheld. */
  recordUnread(name: string | undefined, status: Exclude<EntryStatus, "parsed">): Result<void>;
}

/** Parses an archive or a message: returns its own text and hands each file inside to `ctx`. */
export type ContainerParser = (
  bytes: Uint8Array,
  ctx: ContainerContext,
) => Promise<Result<ParsedSegment[]>>;
